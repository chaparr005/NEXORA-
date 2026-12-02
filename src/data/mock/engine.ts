// Motor del MockClient: reproduce en memoria las reglas de las funciones SQL v0.2
// (ingest_order, set_order_status, record_failure, claim_retries, request_retry...).
// NO es seguridad: la seguridad real vive en PostgreSQL. Sirve para desarrollar y probar la UI
// contra el comportamiento esperado, y para probar esas reglas sin una base de datos.

import type {
  ActorType, Alert, AuditEvent, AuditEventType, AttemptTrigger, DuplicateAttempt, ErrorClass,
  FailedAttempt, FailedOrder, Integration, Member, Order, OrderSource, OrderStatus,
  Organization, ResolutionType, ValidationResult,
} from '../types';

export interface Db {
  orgs: Organization[];
  members: Member[];
  integrations: Integration[];
  sources: OrderSource[];
  orders: Order[];
  dups: DuplicateAttempt[];
  failed: FailedOrder[];
  attempts: FailedAttempt[];
  alerts: Alert[];
  audit: AuditEvent[];
}

export const MAX_RETRIES_DEFAULT = 5;
export const LEASE_MS = 15 * 60_000;
export const BULK_RETRY_MAX = 100;
export const BULK_STAGGER_MS = 2_000;

const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  received: ['validated', 'rejected', 'failed'],
  validated: ['processing', 'failed'],
  processing: ['processed', 'failed'],
  failed: ['received', 'validated', 'processing', 'processed', 'discarded'],
  rejected: [], processed: [], discarded: [],
};

export function transitionAllowed(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Hash determinista (cyrb53) del JSON canónico: solo para el mock; el SQL usa sha256. */
export function payloadHash(payload: unknown): string {
  const s = stableStringify(payload);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(',')}}`;
}

export interface Actor { userId: string; email: string }

export class EngineError extends Error {}

export class Engine {
  private counters = new Map<string, number>();

  constructor(
    public db: Db,
    public clock: () => number,
    public rng: () => number,
  ) {}

  now(): string { return new Date(this.clock()).toISOString(); }

  id(prefix: string): string {
    const n = (this.counters.get(prefix) ?? 0) + 1;
    this.counters.set(prefix, n);
    return `${prefix}_${n.toString(36).padStart(5, '0')}`;
  }

  private num(prefix: string): number {
    const n = (this.counters.get(prefix) ?? 0) + 1;
    this.counters.set(prefix, n);
    return n;
  }

  backoffMs(n: number): number {
    const base = Math.min(6 * 3_600_000, 5 * 60_000 * 2 ** Math.max(n, 0));
    return Math.round(base * (0.9 + this.rng() * 0.2));
  }

  // ---------- auditoría (append-only: solo se agrega) ----------
  audit(
    org: string, event: AuditEventType,
    o: {
      order?: Order | null; run?: string | null; actorType?: ActorType; actor?: Actor | null;
      entityType?: string; entityId?: string; details?: Record<string, unknown>; isTest?: boolean;
    } = {},
  ): void {
    const orgRow = this.db.orgs.find((x) => x.id === org);
    this.db.audit.push({
      id: this.num('audit'), organization_id: org, order_id: o.order?.id ?? null, event_type: event,
      source: o.order?.source ?? null, external_id: o.order?.external_id ?? null,
      run_id: o.run ?? null, actor_type: o.actorType ?? 'system',
      actor_user_id: o.actor?.userId ?? null, actor_email: o.actor?.email ?? null,
      entity_type: o.entityType ?? null, entity_id: o.entityId ?? null,
      details: o.details ?? {}, is_test: !!(o.isTest || o.order?.is_test || orgRow?.is_test),
      created_at: this.now(),
    });
  }

  // ---------- ingest_order ----------
  ingestOrder(
    org: string, source: string, externalIdRaw: string, payload: Record<string, unknown>,
    runId: string, isTest = false,
  ): { order_id: string; outcome: 'created' | 'duplicate'; existing_status: OrderStatus } {
    const ext = (externalIdRaw ?? '').trim();
    if (!payload) throw new EngineError('payload requerido');
    if (!ext) throw new EngineError('external_id requerido');
    if (ext.length > 200) throw new EngineError('external_id demasiado largo');
    const orgRow = this.db.orgs.find((o) => o.id === org);
    if (!orgRow) throw new EngineError(`organización ${org} no existe`);
    if (!orgRow.is_active) throw new EngineError(`organización ${org} suspendida`);
    const src = this.db.sources.find((s) => s.organization_id === org && s.source_key === source && s.is_active);
    if (!src) throw new EngineError(`fuente ${source} inexistente o inactiva`);
    const integ = src.integration_id ? this.db.integrations.find((i) => i.id === src.integration_id) : null;
    if (integ && !integ.is_active) throw new EngineError(`la integración de la fuente ${source} está desactivada`);

    const hash = payloadHash(payload);
    const testFlag = orgRow.is_test || isTest;
    const existing = this.db.orders.find(
      (o) => o.organization_id === org && o.source === source && o.external_id === ext,
    );

    if (!existing) {
      const t = this.now();
      const order: Order = {
        id: this.id('ord'), organization_id: org, source, external_id: ext, status: 'received',
        rejection_code: null, rejection_reason: null, validation_result: null, payload,
        normalized: null, payload_hash: hash, payload_purged_at: null, run_id: runId,
        is_test: testFlag, received_at: t, validated_at: null, processing_started_at: null,
        processed_at: null, status_changed_at: t, duplicate_count: 0, last_duplicate_at: null,
        has_conflicting_duplicate: false,
      };
      this.db.orders.push(order);
      this.audit(org, 'ORDER_RECEIVED', { order, run: runId, actorType: 'n8n' });
      if (integ) {
        integ.last_received_at = t; integ.last_activity_at = t; integ.consecutive_errors = 0;
        if (integ.health_status !== 'inactive') integ.health_status = 'healthy';
      }
      return { order_id: order.id, outcome: 'created', existing_status: 'received' };
    }

    const same = existing.payload_hash === hash;
    existing.duplicate_count += 1;
    existing.last_duplicate_at = this.now();
    existing.has_conflicting_duplicate = existing.has_conflicting_duplicate || !same;
    this.db.dups.push({
      id: this.num('dup'), organization_id: org, order_id: existing.id, source, external_id: ext,
      run_id: runId, payload_hash: hash, same_payload: same, payload: same ? null : payload,
      received_at: this.now(),
    });
    this.audit(org, 'DUPLICATE_DETECTED', {
      order: existing, run: runId, actorType: 'n8n',
      details: { original_order_id: existing.id, same_payload: same, original_status: existing.status },
    });
    if (integ) { integ.last_received_at = this.now(); integ.last_activity_at = this.now(); }
    return { order_id: existing.id, outcome: 'duplicate', existing_status: existing.status };
  }

  // ---------- set_order_status ----------
  setOrderStatus(
    org: string, orderId: string, next: OrderStatus, runId: string,
    opts: {
      rejectionCode?: string; reason?: string; details?: Record<string, unknown>;
      validationResult?: ValidationResult; normalized?: Record<string, unknown>;
    } = {},
  ): void {
    if (next === 'received' || next === 'failed' || next === 'discarded') {
      throw new EngineError(`estado ${next} no se fija con set_order_status`);
    }
    if (next === 'rejected' && (!opts.rejectionCode || !opts.reason)) {
      throw new EngineError('un rechazo requiere rejection_code y reason');
    }
    const o = this.mustOrder(org, orderId);
    if (o.status === 'failed') throw new EngineError('el pedido está en failed: debe retomarse con claim_retries');
    this.applyStatus(o, next);
    if (next === 'rejected') { o.rejection_code = opts.rejectionCode ?? null; o.rejection_reason = opts.reason ?? null; }
    if (opts.validationResult) o.validation_result = opts.validationResult;
    if (opts.normalized) o.normalized = opts.normalized;
    const t = this.now();
    if (next === 'validated') o.validated_at = t;
    if (next === 'processing') o.processing_started_at = t;
    if (next === 'processed') o.processed_at = t;

    const ev: AuditEventType = ({
      validated: 'ORDER_VALIDATED', rejected: 'ORDER_REJECTED',
      processing: 'ORDER_PROCESSING', processed: 'ORDER_PROCESSED',
    } as const)[next];
    this.audit(org, ev, {
      order: o, run: runId, actorType: 'n8n',
      details: { ...(opts.details ?? {}), ...(opts.reason ? { reason: opts.reason } : {}),
        ...(opts.rejectionCode ? { rejection_code: opts.rejectionCode } : {}) },
    });

    if (next === 'processed' || next === 'rejected') {
      const f = this.db.failed.find((x) => x.order_id === o.id && x.status === 'retrying');
      if (f) {
        f.status = 'resolved'; f.resolved_at = t; f.resolution_type = 'retry_completed';
        f.next_retry_at = null;
        for (const a of this.db.attempts.filter((x) => x.failed_order_id === f.id && x.outcome === 'in_progress')) {
          a.outcome = 'succeeded'; a.finished_at = t;
        }
        this.audit(org, 'RETRY_SUCCEEDED', {
          order: o, run: runId, actorType: 'n8n',
          details: { failed_order_id: f.id, retry_count: f.retry_count, final_status: next },
        });
      }
    }
  }

  /** Trigger orders_guard: la máquina de estados se impone SIEMPRE. */
  private applyStatus(o: Order, next: OrderStatus): void {
    if (!transitionAllowed(o.status, next)) {
      throw new EngineError(`transición de estado inválida: ${o.status} -> ${next}`);
    }
    o.status = next;
    o.status_changed_at = this.now();
  }

  // ---------- record_failure ----------
  recordFailure(
    org: string, orderId: string, stage: string, errorClass: ErrorClass,
    code: string | null, message: string | null, runId: string,
  ): string {
    if (!/^[a-z_]{2,40}$/.test(stage)) throw new EngineError('etapa inválida');
    const o = this.mustOrder(org, orderId);
    if (o.status === 'processed' || o.status === 'rejected' || o.status === 'discarded') {
      throw new EngineError(`pedido en estado terminal (${o.status}): no admite fallos`);
    }
    const msg = (message ?? '').slice(0, 2000);
    const t = this.now();
    let f = this.db.failed.find((x) => x.order_id === o.id && x.status !== 'resolved');
    let attemptNo: number;
    let exhausted = false;

    if (!f) {
      const permanent = errorClass === 'permanent';
      f = {
        id: this.id('fail'), organization_id: org, order_id: o.id, stage, error_class: errorClass,
        error_code: code, error_message: msg, status: permanent ? 'abandoned' : 'pending',
        retry_count: 0, max_retries: MAX_RETRIES_DEFAULT,
        next_retry_at: permanent ? null : new Date(this.clock() + this.backoffMs(0)).toISOString(),
        abandoned_reason: permanent ? 'permanent_error' : null, retry_requested_by: null,
        first_error_at: t, last_error_at: t, resolved_at: null, resolved_by: null,
        resolution_type: null, resolution_note: null,
      };
      this.db.failed.push(f);
      attemptNo = 1;
      this.db.attempts.push({
        id: this.num('attempt'), organization_id: org, failed_order_id: f.id, attempt_no: 1,
        trigger_type: 'initial', stage, outcome: 'failed', error_class: errorClass,
        error_code: code, error_message: msg, run_id: runId, requested_by: null,
        started_at: t, finished_at: t,
      });
    } else {
      const inProgress = f.status === 'retrying'
        ? this.db.attempts.find((a) => a.failed_order_id === f!.id && a.outcome === 'in_progress')
        : undefined;
      if (inProgress) {
        Object.assign(inProgress, {
          outcome: 'failed', stage, error_class: errorClass, error_code: code,
          error_message: msg, run_id: runId, finished_at: t,
        });
        attemptNo = inProgress.attempt_no;
      } else {
        attemptNo = Math.max(0, ...this.db.attempts.filter((a) => a.failed_order_id === f!.id).map((a) => a.attempt_no)) + 1;
        this.db.attempts.push({
          id: this.num('attempt'), organization_id: org, failed_order_id: f.id, attempt_no: attemptNo,
          trigger_type: 'auto', stage, outcome: 'failed', error_class: errorClass,
          error_code: code, error_message: msg, run_id: runId, requested_by: null,
          started_at: t, finished_at: t,
        });
      }
      if (errorClass === 'permanent') {
        f.status = 'abandoned'; f.abandoned_reason = 'permanent_error'; f.next_retry_at = null;
      } else if (f.retry_count >= f.max_retries) {
        exhausted = f.status !== 'abandoned';
        f.status = 'abandoned'; f.abandoned_reason = 'max_retries'; f.next_retry_at = null;
      } else {
        f.status = 'pending'; f.abandoned_reason = null;
        f.next_retry_at = new Date(this.clock() + this.backoffMs(f.retry_count)).toISOString();
      }
      Object.assign(f, { stage, error_class: errorClass, error_code: code, error_message: msg,
        last_error_at: t });
    }

    if (o.status !== 'failed') this.applyStatus(o, 'failed');
    this.audit(org, 'ERROR', {
      order: o, run: runId, actorType: 'n8n',
      details: { failed_order_id: f.id, attempt_no: attemptNo, stage, error_class: errorClass,
        code, message: msg, next_status: f.status },
    });
    if (exhausted) {
      this.audit(org, 'RETRY_EXHAUSTED', {
        order: o, run: runId, actorType: 'n8n',
        details: { failed_order_id: f.id, max_retries: f.max_retries },
      });
    }
    return f.id;
  }

  // ---------- claim_retries ----------
  claimRetries(runId: string, limit = 10, org?: string): {
    failed_order_id: string; org_id: string; order_id: string; stage: string;
    resume_status: OrderStatus; attempt_no: number; trigger_type: AttemptTrigger;
  }[] {
    const now = this.clock();
    const out: ReturnType<Engine['claimRetries']> = [];
    const due = this.db.failed
      .filter((f) => {
        if (org && f.organization_id !== org) return false;
        if (!this.db.orgs.find((o) => o.id === f.organization_id)?.is_active) return false;
        const lease = this.leaseOf(f);
        return ((f.status === 'pending' || f.status === 'retry_requested') && f.next_retry_at !== null
          && Date.parse(f.next_retry_at) <= now)
          || (f.status === 'retrying' && lease !== null && lease < now);
      })
      .sort((a, b) => Date.parse(a.next_retry_at ?? a.last_error_at) - Date.parse(b.next_retry_at ?? b.last_error_at))
      .slice(0, Math.min(Math.max(limit, 1), 50));

    for (const f of due) {
      const o = this.mustOrder(f.organization_id, f.order_id);
      if (f.status === 'retrying') {
        for (const a of this.db.attempts.filter((x) => x.failed_order_id === f.id && x.outcome === 'in_progress')) {
          a.outcome = 'failed'; a.error_code ??= 'lease_expired';
          a.error_message ??= 'El intento anterior no reportó resultado'; a.finished_at = this.now();
        }
        if (f.retry_count >= f.max_retries) {
          f.status = 'abandoned'; f.abandoned_reason = 'max_retries'; f.next_retry_at = null;
          this.leases.delete(f.id);
          this.audit(f.organization_id, 'RETRY_EXHAUSTED', {
            order: o, run: runId, actorType: 'n8n',
            details: { failed_order_id: f.id, reason: 'lease_expired' },
          });
          continue;
        }
      }
      const trig: AttemptTrigger = f.status === 'retry_requested' ? 'manual' : 'auto';
      let resume = o.status;
      if (o.status === 'failed') {
        resume = f.stage === 'processing' ? 'validated' : 'received';
        this.applyStatus(o, resume);
      }
      const n = Math.max(0, ...this.db.attempts.filter((a) => a.failed_order_id === f.id).map((a) => a.attempt_no)) + 1;
      f.status = 'retrying'; f.retry_count += 1; f.next_retry_at = null;
      this.leases.set(f.id, now + LEASE_MS);
      this.db.attempts.push({
        id: this.num('attempt'), organization_id: f.organization_id, failed_order_id: f.id,
        attempt_no: n, trigger_type: trig, stage: f.stage, outcome: 'in_progress',
        error_class: null, error_code: null, error_message: null, run_id: runId,
        requested_by: trig === 'manual' ? f.retry_requested_by : null,
        started_at: this.now(), finished_at: null,
      });
      this.audit(f.organization_id, 'RETRY_STARTED', {
        order: o, run: runId, actorType: 'n8n',
        details: { failed_order_id: f.id, attempt_no: n, trigger: trig, stage: f.stage, resume_status: resume },
      });
      out.push({ failed_order_id: f.id, org_id: f.organization_id, order_id: o.id, stage: f.stage,
        resume_status: resume, attempt_no: n, trigger_type: trig });
    }
    return out;
  }

  private leases = new Map<string, number>();
  private leaseOf(f: FailedOrder): number | null { return this.leases.get(f.id) ?? null; }

  // ---------- acciones del dashboard (la autorización se valida en el cliente) ----------
  requestRetry(failedId: string, actor: Actor, note: string | null, delayMs = 0): void {
    const f = this.mustFailed(failedId);
    if (f.status !== 'pending' && f.status !== 'abandoned') {
      throw new EngineError(`estado no reintentable: ${f.status}`);
    }
    const prev = f.status;
    f.status = 'retry_requested';
    f.next_retry_at = new Date(this.clock() + delayMs).toISOString();
    f.max_retries = Math.max(f.max_retries, f.retry_count + 1);
    f.abandoned_reason = null;
    f.retry_requested_by = actor.userId;
    const o = this.mustOrder(f.organization_id, f.order_id);
    this.audit(f.organization_id, 'RETRY_REQUESTED', {
      order: o, actorType: 'user', actor, details: { failed_order_id: f.id, previous_status: prev, note },
    });
  }

  requestRetryBulk(ids: string[], actor: Actor, note: string | null): {
    requested: number; skipped: { id: string; reason: string }[];
  } {
    if (!ids || ids.length === 0) throw new EngineError('lista vacía');
    if (ids.length > BULK_RETRY_MAX) throw new EngineError(`máximo ${BULK_RETRY_MAX} casos por solicitud`);
    const skipped: { id: string; reason: string }[] = [];
    let ok = 0;
    for (const id of ids) {
      try {
        this.requestRetry(id, actor, note, ok * BULK_STAGGER_MS);
        ok += 1;
      } catch (e) {
        skipped.push({ id, reason: e instanceof Error ? e.message : String(e) });
      }
    }
    return { requested: ok, skipped };
  }

  resolveFailureManually(
    failedId: string, resolution: 'manually_processed' | 'discarded', note: string, actor: Actor,
  ): void {
    if (resolution !== 'manually_processed' && resolution !== 'discarded') {
      throw new EngineError('resolución inválida');
    }
    if ((note ?? '').trim().length < 5) {
      throw new EngineError('la nota de resolución es obligatoria (mín. 5 caracteres)');
    }
    const f = this.mustFailed(failedId);
    if (f.status === 'resolved' || f.status === 'retrying') {
      throw new EngineError(`el caso está en estado ${f.status} y no puede resolverse manualmente`);
    }
    const o = this.mustOrder(f.organization_id, f.order_id);
    if (o.status === 'failed') {
      this.applyStatus(o, resolution === 'manually_processed' ? 'processed' : 'discarded');
      if (resolution === 'manually_processed') o.processed_at = this.now();
    }
    f.status = 'resolved'; f.resolved_at = this.now(); f.resolved_by = actor.userId;
    f.resolution_type = resolution as ResolutionType; f.resolution_note = note;
    f.next_retry_at = null; f.abandoned_reason = null;
    this.audit(f.organization_id, 'FAILURE_RESOLVED_MANUALLY', {
      order: o, actorType: 'user', actor, details: { failed_order_id: f.id, resolution, note },
    });
  }

  acknowledgeAlert(alertId: string, actor: Actor, assignTo: string | null): void {
    const a = this.mustAlert(alertId);
    if (a.status !== 'open') throw new EngineError(`la alerta ya está en estado ${a.status}`);
    if (assignTo) {
      const m = this.db.members.find((x) => x.organization_id === a.organization_id && x.user_id === assignTo
        && x.status === 'active' && (x.role === 'admin' || x.role === 'operator'));
      if (!m) throw new EngineError('el responsable debe ser un admin/operador activo de la empresa');
    }
    a.status = 'acknowledged'; a.acknowledged_by = actor.userId; a.acknowledged_at = this.now();
    a.assigned_to = assignTo ?? a.assigned_to;
    this.audit(a.organization_id, 'ALERT_ACKNOWLEDGED', {
      actorType: 'user', actor, entityType: 'alert', entityId: a.id, details: { assigned_to: assignTo },
    });
  }

  resolveAlert(alertId: string, note: string | null, actor: Actor): void {
    const a = this.mustAlert(alertId);
    if (a.status !== 'open' && a.status !== 'acknowledged') {
      throw new EngineError(`la alerta ya está en estado ${a.status}`);
    }
    a.status = 'resolved'; a.resolved_by = actor.userId; a.resolved_at = this.now(); a.resolution_note = note;
    this.audit(a.organization_id, 'ALERT_RESOLVED', {
      actorType: 'user', actor, entityType: 'alert', entityId: a.id, details: { note },
    });
  }

  // ---------- helpers ----------
  mustOrder(org: string, id: string): Order {
    const o = this.db.orders.find((x) => x.id === id && x.organization_id === org);
    if (!o) throw new EngineError(`pedido ${id} no existe en la organización ${org}`);
    return o;
  }
  mustFailed(id: string): FailedOrder {
    const f = this.db.failed.find((x) => x.id === id);
    if (!f) throw new EngineError('caso de fallo inexistente');
    return f;
  }
  private mustAlert(id: string): Alert {
    const a = this.db.alerts.find((x) => x.id === id);
    if (!a) throw new EngineError('alerta inexistente');
    return a;
  }
}
