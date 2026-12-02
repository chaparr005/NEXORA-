import type { NexoraClient, Page, SummaryQuery } from '../client';
import type {
  Alert, AuditEvent, DashboardSummary, DuplicateAttempt, FailedAttempt, FailedOrder, FailedStatus,
  Integration, Member, Membership, Order, OrderFilters, OrderSource, Organization, OrgRole,
  RejectionReasonRow, Session, TimelineEntry, TimeseriesPoint,
} from '../types';
import {
  assertRange, computeRejectionsByReason, computeSummary, computeTimeseries,
  type Bucket, type MetricFilters, type SourceIntegrationMap,
} from '../../lib/metrics';
import { denialReason, type Capability } from '../../lib/permissions';
import { Engine, EngineError } from './engine';
import { buildDemoDb, DEMO_USER, ORG_MAIN } from './seed';

export interface DemoState {
  /** Rol del usuario en la empresa principal (conmutador de demostración). */
  role: OrgRole;
  aal: 'aal1' | 'aal2';
  platformAdmin: boolean;
}

export class MockClient implements NexoraClient {
  readonly kind = 'mock' as const;
  readonly engine: Engine;
  demo: DemoState = { role: 'admin', aal: 'aal2', platformAdmin: false };
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(opts: { now?: number; seed?: number; clock?: () => number } = {}) {
    const now = opts.now ?? Date.now();
    this.engine = buildDemoDb(now, opts.seed ?? 42, opts.clock ?? Date.now);
  }

  // ---------- demo / sesión ----------
  setDemo(patch: Partial<DemoState>): void {
    this.demo = { ...this.demo, ...patch };
    this.emit();
  }

  async getSession(): Promise<Session> {
    return {
      user_id: DEMO_USER.userId, email: DEMO_USER.email, aal: this.demo.aal,
      is_platform_admin: this.demo.platformAdmin,
    };
  }

  private roleIn(orgId: string): OrgRole {
    const org = this.engine.db.orgs.find((o) => o.id === orgId);
    const m = this.engine.db.members.find(
      (x) => x.organization_id === orgId && x.user_id === DEMO_USER.userId && x.status === 'active',
    );
    // Misma regla que my_org_ids(): membresía activa en empresa activa.
    if (!org || !org.is_active || !m) throw new Error('no autorizado');
    return orgId === ORG_MAIN ? this.demo.role : m.role;
  }

  private need(orgId: string, cap: Capability): OrgRole {
    const role = this.roleIn(orgId);
    const reason = denialReason(role, cap, this.demo.aal);
    if (reason === 'role') throw new Error('no autorizado');
    if (reason === 'mfa') throw new Error('esta operación requiere MFA (aal2)');
    return role;
  }

  private actor() { return { userId: DEMO_USER.userId, email: DEMO_USER.email }; }

  // ---------- lectura ----------
  async getMyMemberships(): Promise<Membership[]> {
    const { db } = this.engine;
    return db.members
      .filter((m) => m.user_id === DEMO_USER.userId)
      .map((m) => {
        const o = db.orgs.find((x) => x.id === m.organization_id) as Organization;
        return {
          organization_id: o.id, name: o.name, slug: o.slug,
          role: o.id === ORG_MAIN ? this.demo.role : m.role,
          member_status: m.status, org_active: o.is_active, is_test: o.is_test,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getOrganization(orgId: string): Promise<Organization> {
    this.roleIn(orgId);
    return { ...(this.engine.db.orgs.find((o) => o.id === orgId) as Organization) };
  }

  private sourceMap(orgId: string): SourceIntegrationMap {
    return new Map(
      this.engine.db.sources.filter((s) => s.organization_id === orgId).map((s) => [s.source_key, s.integration_id]),
    );
  }

  async listOrders(orgId: string, f: OrderFilters, cursor: string | null = null, limit = 25): Promise<Page<Order>> {
    this.need(orgId, 'view_orders');
    const map = this.sourceMap(orgId);
    const from = Date.parse(f.from), to = Date.parse(f.to);
    const q = (f.query ?? '').trim().toLowerCase();
    const openFailed = new Set(
      this.engine.db.failed.filter((x) => x.organization_id === orgId && x.status !== 'resolved').map((x) => x.order_id),
    );
    const all = this.engine.db.orders
      .filter((o) => o.organization_id === orgId)
      .filter((o) => {
        const t = Date.parse(o.received_at);
        if (t < from || t >= to) return false;
        if (f.includeTest === false && o.is_test) return false;
        if (f.statuses?.length && !f.statuses.includes(o.status)) return false;
        if (f.source && o.source !== f.source) return false;
        if (f.integrationId && map.get(o.source) !== f.integrationId) return false;
        if (f.onlyWithDuplicates && o.duplicate_count === 0) return false;
        if (f.onlyConflicting && !o.has_conflicting_duplicate) return false;
        if (f.onlyOpenFailure && !openFailed.has(o.id)) return false;
        if (q && !(o.external_id.toLowerCase().includes(q) || o.run_id === f.query?.trim() || o.id === f.query?.trim())) return false;
        return true;
      })
      .sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at) || b.id.localeCompare(a.id));
    const start = cursor ? Number(cursor) : 0;
    const rows = all.slice(start, start + limit).map((o) => ({ ...o }));
    const nextIdx = start + limit;
    return { rows, next: nextIdx < all.length ? String(nextIdx) : null, total: all.length };
  }

  async getOrder(orgId: string, orderId: string): Promise<Order> {
    this.need(orgId, 'view_orders');
    const o = this.engine.db.orders.find((x) => x.id === orderId && x.organization_id === orgId);
    if (!o) throw new Error('pedido no encontrado'); // nunca filtrar silenciosamente otra empresa
    return { ...o };
  }

  async listDuplicates(orgId: string, orderId: string): Promise<DuplicateAttempt[]> {
    this.need(orgId, 'view_orders');
    return this.engine.db.dups.filter((d) => d.organization_id === orgId && d.order_id === orderId)
      .sort((a, b) => Date.parse(b.received_at) - Date.parse(a.received_at)).map((d) => ({ ...d }));
  }

  async orderTimeline(orgId: string, orderId: string): Promise<TimelineEntry[]> {
    this.need(orgId, 'view_orders'); // el operador ve la historia de SU pedido sin acceso a toda la auditoría
    const events = this.engine.db.audit
      .filter((a) => a.organization_id === orgId && a.order_id === orderId)
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id);
    return events.map((a, i) => ({
      event_at: a.created_at, event_type: a.event_type, run_id: a.run_id, actor_type: a.actor_type,
      actor_label: a.actor_type === 'user' || a.actor_type === 'platform_admin' ? (a.actor_email ?? 'usuario') : a.actor_type,
      details: a.details,
      ms_since_previous: i === 0 ? null : Date.parse(a.created_at) - Date.parse((events[i - 1] as AuditEvent).created_at),
    }));
  }

  async listFailedOrders(orgId: string, statuses?: FailedStatus[]): Promise<FailedOrder[]> {
    this.need(orgId, 'view_errors');
    return this.engine.db.failed
      .filter((f) => f.organization_id === orgId && (!statuses?.length || statuses.includes(f.status)))
      .sort((a, b) => Date.parse(b.last_error_at) - Date.parse(a.last_error_at)).map((f) => ({ ...f }));
  }

  async listAttempts(orgId: string, failedId: string): Promise<FailedAttempt[]> {
    this.need(orgId, 'view_errors');
    return this.engine.db.attempts
      .filter((a) => a.organization_id === orgId && a.failed_order_id === failedId)
      .sort((a, b) => a.attempt_no - b.attempt_no).map((a) => ({ ...a }));
  }

  async listAlerts(orgId: string): Promise<Alert[]> {
    this.need(orgId, 'view_alerts');
    const rank = { critical: 3, high: 2, medium: 1, low: 0 } as const;
    return this.engine.db.alerts.filter((a) => a.organization_id === orgId)
      .sort((a, b) => rank[b.severity] - rank[a.severity] || Date.parse(b.last_seen_at) - Date.parse(a.last_seen_at))
      .map((a) => ({ ...a }));
  }

  async listIntegrations(orgId: string): Promise<Integration[]> {
    this.need(orgId, 'view_integrations');
    return this.engine.db.integrations.filter((i) => i.organization_id === orgId).map((i) => ({ ...i }));
  }

  async listSources(orgId: string): Promise<OrderSource[]> {
    this.roleIn(orgId);
    return this.engine.db.sources.filter((s) => s.organization_id === orgId).map((s) => ({ ...s }));
  }

  async listMembers(orgId: string): Promise<Member[]> {
    this.need(orgId, 'view_team');
    return this.engine.db.members.filter((m) => m.organization_id === orgId).map((m) => ({ ...m }));
  }

  async listAuditEvents(orgId: string, limit = 200): Promise<AuditEvent[]> {
    this.need(orgId, 'view_audit');
    return this.engine.db.audit.filter((a) => a.organization_id === orgId)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id)
      .slice(0, limit).map((a) => ({ ...a }));
  }

  // ---------- métricas ----------
  private mf(q: SummaryQuery): MetricFilters {
    assertRange(q.from, q.to);
    return { from: q.from, to: q.to, source: q.source, integrationId: q.integrationId, includeTest: q.includeTest };
  }

  async dashboardSummary(orgId: string, q: SummaryQuery): Promise<DashboardSummary> {
    this.need(orgId, 'view_orders');
    const { db } = this.engine;
    return computeSummary(
      db.orders.filter((o) => o.organization_id === orgId),
      db.dups.filter((d) => d.organization_id === orgId),
      db.failed.filter((f) => f.organization_id === orgId),
      db.alerts.filter((a) => a.organization_id === orgId),
      this.mf(q), this.sourceMap(orgId),
    );
  }

  async ordersTimeseries(orgId: string, q: SummaryQuery, bucket: Bucket): Promise<TimeseriesPoint[]> {
    this.need(orgId, 'view_orders');
    const org = this.engine.db.orgs.find((o) => o.id === orgId) as Organization;
    return computeTimeseries(
      this.engine.db.orders.filter((o) => o.organization_id === orgId),
      this.mf(q), this.sourceMap(orgId), bucket, org.timezone,
    );
  }

  async rejectionsByReason(orgId: string, q: SummaryQuery): Promise<RejectionReasonRow[]> {
    this.need(orgId, 'view_orders');
    return computeRejectionsByReason(
      this.engine.db.orders.filter((o) => o.organization_id === orgId), this.mf(q), this.sourceMap(orgId),
    );
  }

  // ---------- acciones ----------
  private act<T>(fn: () => T): T {
    try {
      const r = fn();
      this.emit();
      return r;
    } catch (e) {
      throw e instanceof EngineError ? new Error(e.message) : e;
    }
  }

  private failedInOrg(orgId: string, failedId: string): FailedOrder {
    const f = this.engine.db.failed.find((x) => x.id === failedId && x.organization_id === orgId);
    if (!f) throw new Error('no autorizado'); // un id de otra empresa no existe para el usuario
    return f;
  }

  async requestRetry(orgId: string, failedId: string, note?: string): Promise<void> {
    this.need(orgId, 'retry_failures'); this.failedInOrg(orgId, failedId);
    this.act(() => this.engine.requestRetry(failedId, this.actor(), note ?? null));
  }

  async requestRetryBulk(orgId: string, ids: string[], note?: string) {
    this.need(orgId, 'retry_failures');
    // En el servidor cada caso se autoriza por separado; aquí se descartan ids ajenos como "no autorizado".
    const own = new Set(this.engine.db.failed.filter((f) => f.organization_id === orgId).map((f) => f.id));
    if (ids.length === 0) throw new Error('lista vacía');
    if (ids.length > 100) throw new Error('máximo 100 casos por solicitud');
    const mine = ids.filter((i) => own.has(i));
    const res = mine.length
      ? this.act(() => this.engine.requestRetryBulk(mine, this.actor(), note ?? null))
      : { requested: 0, skipped: [] as { id: string; reason: string }[] };
    for (const id of ids.filter((i) => !own.has(i))) res.skipped.push({ id, reason: 'no autorizado' });
    return res;
  }

  async resolveFailureManually(orgId: string, failedId: string, resolution: 'manually_processed' | 'discarded', note: string): Promise<void> {
    this.need(orgId, 'resolve_failures'); this.failedInOrg(orgId, failedId);
    this.act(() => this.engine.resolveFailureManually(failedId, resolution, note, this.actor()));
  }

  private alertInOrg(orgId: string, id: string): void {
    if (!this.engine.db.alerts.some((a) => a.id === id && a.organization_id === orgId)) throw new Error('no autorizado');
  }

  async acknowledgeAlert(orgId: string, alertId: string, assignTo?: string): Promise<void> {
    this.need(orgId, 'handle_alerts'); this.alertInOrg(orgId, alertId);
    this.act(() => this.engine.acknowledgeAlert(alertId, this.actor(), assignTo ?? null));
  }

  async resolveAlert(orgId: string, alertId: string, note?: string): Promise<void> {
    this.need(orgId, 'handle_alerts'); this.alertInOrg(orgId, alertId);
    this.act(() => this.engine.resolveAlert(alertId, note ?? null, this.actor()));
  }

  async logExport(orgId: string, kind: 'orders' | 'errors' | 'alerts' | 'audit' | 'search' | 'report', filters: Record<string, unknown>, rowCount: number): Promise<void> {
    this.need(orgId, kind === 'audit' ? 'export_audit' : 'export_csv');
    this.act(() => this.engine.audit(orgId, 'DATA_EXPORTED', {
      actorType: 'user', actor: this.actor(), entityType: 'export', entityId: kind,
      details: { filters, row_count: rowCount },
    }));
  }

  // ---------- tiempo real simulado ----------
  subscribe(orgId: string, onChange: () => void): () => void {
    void orgId;
    this.listeners.add(onChange);
    if (!this.timer && typeof setInterval !== 'undefined') {
      this.timer = setInterval(() => this.tick(), 10_000);
    }
    return () => {
      this.listeners.delete(onChange);
      if (this.listeners.size === 0 && this.timer) { clearInterval(this.timer); this.timer = null; }
    };
  }

  private emit(): void { for (const l of [...this.listeners]) l(); }

  /** Simula la llegada de un pedido nuevo desde n8n (para ver el tiempo real). */
  tick(): void {
    const e = this.engine;
    const n = e.db.orders.length + 1;
    const src = (['FICT-SHOP', 'FICT-MARKET', 'FICT-B2B'] as const)[n % 3] as string;
    const ext = `LIVE-${Date.now().toString(36)}-${n}`;
    const run = `run_live_${n}`;
    try {
      const { order_id } = e.ingestOrder(ORG_MAIN, src, ext, { order_ref: ext, total: 40000 + (n % 5) * 10000, currency: 'COP', customer: { name: 'Cliente Ficticio Live' } }, run);
      e.setOrderStatus(ORG_MAIN, order_id, 'validated', run, { validationResult: { passed: true, checks: [{ rule: 'items_presentes', passed: true }] } });
      if (n % 5 === 0) e.setOrderStatus(ORG_MAIN, order_id, 'processing', run); // algunos quedan en curso
      else { e.setOrderStatus(ORG_MAIN, order_id, 'processing', run); e.setOrderStatus(ORG_MAIN, order_id, 'processed', run); }
      this.emit();
    } catch { /* la simulación nunca debe romper la UI */ }
  }
}
