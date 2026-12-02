import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDemoDb, DEMO_USER, ORG_MAIN, ORG_OTHER } from '../src/data/mock/seed';
import { BULK_RETRY_MAX, EngineError, transitionAllowed } from '../src/data/mock/engine';
import type { OrderStatus } from '../src/data/types';

const NOW = Date.parse('2026-12-01T15:00:00.000Z');
const MIN = 60_000;
const HOUR = 3_600_000;

function fresh() {
  const clockRef = { t: NOW };
  const eng = buildDemoDb(NOW, 42, () => clockRef.t);
  return { eng, clockRef };
}

const payload = (n = 1) => ({ order_ref: `X-${n}`, total: 50000, currency: 'COP' });

test('idempotencia: 50 ingestas del mismo pedido producen 1 pedido y 49 duplicados', () => {
  const { eng } = fresh();
  const before = eng.db.orders.length;
  const outcomes = Array.from({ length: 50 }, (_, i) =>
    eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', 'IDEM-1', payload(), `run_${i}`).outcome);
  assert.equal(outcomes.filter((o) => o === 'created').length, 1);
  assert.equal(outcomes.filter((o) => o === 'duplicate').length, 49);
  assert.equal(eng.db.orders.length, before + 1);
  const o = eng.db.orders.find((x) => x.external_id === 'IDEM-1')!;
  assert.equal(o.duplicate_count, 49);
  assert.equal(eng.db.dups.filter((d) => d.order_id === o.id).length, 49);
  assert.equal(eng.db.audit.filter((a) => a.order_id === o.id && a.event_type === 'DUPLICATE_DETECTED').length, 49);
});

test('idempotencia: external_id con espacios laterales no evade la clave única', () => {
  const { eng } = fresh();
  const a = eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', 'ESP-1', payload(), 'r1');
  const b = eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', '  ESP-1 ', payload(), 'r2');
  assert.equal(b.outcome, 'duplicate');
  assert.equal(a.order_id, b.order_id);
  assert.throws(() => eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', '   ', payload(), 'r3'), EngineError);
});

test('idempotencia: el mismo external_id es válido en otra fuente u otra empresa', () => {
  const { eng } = fresh();
  const a = eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', 'SAME-1', payload(), 'r1');
  const b = eng.ingestOrder(ORG_MAIN, 'FICT-MARKET', 'SAME-1', payload(), 'r2');
  const c = eng.ingestOrder(ORG_OTHER, 'FICT-OTRA', 'SAME-1', payload(), 'r3');
  assert.deepEqual([a.outcome, b.outcome, c.outcome], ['created', 'created', 'created']);
  assert.equal(new Set([a.order_id, b.order_id, c.order_id]).size, 3);
});

test('duplicado con contenido distinto: marca el conflicto y NO altera el original', () => {
  const { eng } = fresh();
  const { order_id } = eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', 'CONF-1', payload(), 'r1');
  const original = JSON.stringify(eng.db.orders.find((o) => o.id === order_id)!.payload);
  eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', 'CONF-1', { ...payload(), total: 99999 }, 'r2');
  const o = eng.db.orders.find((x) => x.id === order_id)!;
  assert.equal(o.has_conflicting_duplicate, true);
  assert.equal(JSON.stringify(o.payload), original);
  const d = eng.db.dups.find((x) => x.order_id === order_id)!;
  assert.equal(d.same_payload, false);
  assert.equal((d.payload as { total: number }).total, 99999);
});

test('ingesta rechaza fuente inexistente, integración desactivada y empresa suspendida', () => {
  const { eng } = fresh();
  assert.throws(() => eng.ingestOrder(ORG_MAIN, 'NO-EXISTE', 'A', payload(), 'r'), /inexistente o inactiva/);
  eng.db.integrations.find((i) => i.id === 'int_shop')!.is_active = false;
  assert.throws(() => eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', 'B', payload(), 'r'), /desactivada/);
  eng.db.orgs.find((o) => o.id === ORG_OTHER)!.is_active = false;
  assert.throws(() => eng.ingestOrder(ORG_OTHER, 'FICT-OTRA', 'C', payload(), 'r'), /suspendida/);
});

test('máquina de estados: transiciones permitidas e inválidas', () => {
  const all: OrderStatus[] = ['received', 'validated', 'rejected', 'processing', 'processed', 'failed', 'discarded'];
  for (const t of ['rejected', 'processed', 'discarded'] as const) {
    for (const to of all) assert.equal(transitionAllowed(t, to), false, `${t} es terminal`);
  }
  assert.equal(transitionAllowed('received', 'processed'), false);
  assert.equal(transitionAllowed('validated', 'rejected'), false);
  assert.equal(transitionAllowed('failed', 'processing'), true);
  const { eng } = fresh();
  const { order_id } = eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', 'ST-1', payload(), 'r');
  assert.throws(() => eng.setOrderStatus(ORG_MAIN, order_id, 'processed', 'r'), /transición de estado inválida/);
  assert.throws(() => eng.setOrderStatus(ORG_MAIN, order_id, 'rejected', 'r'), /rejection_code/);
  assert.throws(() => eng.setOrderStatus(ORG_MAIN, order_id, 'failed', 'r'), /no se fija con set_order_status/);
});

test('cada transición deja su evento de auditoría y la auditoría solo crece', () => {
  const { eng } = fresh();
  const { order_id } = eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', 'AUD-1', payload(), 'r');
  const n0 = eng.db.audit.length;
  eng.setOrderStatus(ORG_MAIN, order_id, 'validated', 'r');
  eng.setOrderStatus(ORG_MAIN, order_id, 'processing', 'r');
  eng.setOrderStatus(ORG_MAIN, order_id, 'processed', 'r');
  const evs = eng.db.audit.slice(n0).map((a) => a.event_type);
  assert.deepEqual(evs, ['ORDER_VALIDATED', 'ORDER_PROCESSING', 'ORDER_PROCESSED']);
  const ids = eng.db.audit.map((a) => a.id);
  assert.deepEqual(ids, [...ids].sort((a, b) => a - b));
  assert.equal(new Set(ids).size, ids.length);
});

function failedOrder(eng: ReturnType<typeof fresh>['eng'], ext: string) {
  const { order_id } = eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', ext, payload(), 'r');
  eng.setOrderStatus(ORG_MAIN, order_id, 'validated', 'r');
  eng.setOrderStatus(ORG_MAIN, order_id, 'processing', 'r');
  const fid = eng.recordFailure(ORG_MAIN, order_id, 'processing', 'transient', 'ERP_TIMEOUT', 'timeout', 'r');
  return { order_id, fid };
}

test('fallos: un solo caso abierto por pedido y el historial conserva cada intento', () => {
  const { eng, clockRef } = fresh();
  const { order_id, fid } = failedOrder(eng, 'F-1');
  assert.equal(eng.db.failed.filter((f) => f.order_id === order_id && f.status !== 'resolved').length, 1);
  assert.equal(eng.db.orders.find((o) => o.id === order_id)!.status, 'failed');
  for (let k = 0; k < 5; k++) {
    clockRef.t += 7 * HOUR; eng.clock = () => clockRef.t;
    eng.claimRetries('w', 50);
    eng.recordFailure(ORG_MAIN, order_id, 'processing', 'transient', `E${k}`, `fallo ${k}`, 'r');
  }
  const f = eng.db.failed.find((x) => x.id === fid)!;
  assert.equal(f.status, 'abandoned');
  assert.equal(f.abandoned_reason, 'max_retries');
  assert.equal(f.retry_count, 5);
  // un nuevo fallo tras abandonar NO crea una segunda fila abierta (corrige P-05)
  eng.recordFailure(ORG_MAIN, order_id, 'processing', 'transient', 'E9', 'otro', 'r');
  assert.equal(eng.db.failed.filter((x) => x.order_id === order_id && x.status !== 'resolved').length, 1);
  const attempts = eng.db.attempts.filter((a) => a.failed_order_id === fid).sort((a, b) => a.attempt_no - b.attempt_no);
  assert.ok(attempts.length >= 6);
  assert.equal(attempts[0]!.trigger_type, 'initial');
  assert.deepEqual(attempts.map((a) => a.attempt_no), attempts.map((_, i) => i + 1));
  assert.ok(attempts.slice(0, 6).every((a) => a.outcome === 'failed'), 'ningún intento se pierde ni se sobrescribe');
  assert.equal(eng.db.audit.filter((a) => a.event_type === 'RETRY_EXHAUSTED' && a.order_id === order_id).length, 1);
});

test('backoff exponencial: crece, respeta el tope de 6 h y el jitter ±10 %', () => {
  const { eng } = fresh();
  for (let n = 0; n < 12; n++) {
    const base = Math.min(6 * HOUR, 5 * MIN * 2 ** n);
    const v = eng.backoffMs(n);
    assert.ok(v >= base * 0.9 - 1 && v <= base * 1.1 + 1, `n=${n}`);
    assert.ok(v <= 6 * HOUR * 1.1 + 1);
  }
});

test('error permanente: abandona de inmediato y no se reintenta solo', () => {
  const { eng, clockRef } = fresh();
  const { order_id } = eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', 'PERM-1', payload(), 'r');
  eng.setOrderStatus(ORG_MAIN, order_id, 'validated', 'r');
  const fid = eng.recordFailure(ORG_MAIN, order_id, 'validation', 'permanent', 'ORDER_LOCKED', 'bloqueado', 'r');
  const f = eng.db.failed.find((x) => x.id === fid)!;
  assert.equal(f.status, 'abandoned');
  assert.equal(f.abandoned_reason, 'permanent_error');
  assert.equal(f.next_retry_at, null);
  clockRef.t += 30 * HOUR;
  assert.equal(eng.claimRetries('w', 50).filter((c) => c.failed_order_id === fid).length, 0);
});

test('reintentos: dos workers nunca reclaman el mismo caso; el éxito cierra el caso sin crear pedidos', () => {
  const { eng, clockRef } = fresh();
  const { order_id, fid } = failedOrder(eng, 'R-1');
  const orders0 = eng.db.orders.length;
  clockRef.t += 10 * MIN;
  const a = eng.claimRetries('w1', 50).filter((c) => c.failed_order_id === fid);
  const b = eng.claimRetries('w2', 50).filter((c) => c.failed_order_id === fid);
  assert.equal(a.length, 1);
  assert.equal(b.length, 0);
  assert.equal(a[0]!.resume_status, 'validated');
  assert.equal(a[0]!.trigger_type, 'auto');
  assert.equal(eng.db.failed.find((f) => f.id === fid)!.status, 'retrying');
  eng.setOrderStatus(ORG_MAIN, order_id, 'processing', 'w1');
  eng.setOrderStatus(ORG_MAIN, order_id, 'processed', 'w1');
  const f = eng.db.failed.find((x) => x.id === fid)!;
  assert.equal(f.status, 'resolved');
  assert.equal(f.resolution_type, 'retry_completed');
  assert.equal(eng.db.orders.length, orders0, 'reintentar nunca crea un pedido nuevo');
  assert.equal(eng.db.attempts.filter((x) => x.failed_order_id === fid).at(-1)!.outcome, 'succeeded');
  assert.equal(eng.db.audit.filter((x) => x.order_id === order_id && x.event_type === 'RETRY_SUCCEEDED').length, 1);
});

test('lease: si el worker muere, otro retoma el caso y el intento huérfano queda cerrado', () => {
  const { eng, clockRef } = fresh();
  const { fid } = failedOrder(eng, 'L-1');
  clockRef.t += 10 * MIN;
  eng.claimRetries('w1', 50);
  clockRef.t += 5 * MIN; // lease (15 min) aún vigente
  assert.equal(eng.claimRetries('w2', 50).filter((c) => c.failed_order_id === fid).length, 0);
  clockRef.t += 20 * MIN; // lease vencido
  const again = eng.claimRetries('w2', 50).filter((c) => c.failed_order_id === fid);
  assert.equal(again.length, 1);
  const attempts = eng.db.attempts.filter((a) => a.failed_order_id === fid).sort((a, b) => a.attempt_no - b.attempt_no);
  assert.equal(attempts[1]!.outcome, 'failed');
  assert.equal(attempts[1]!.error_code, 'lease_expired');
});

test('reintento manual: solo desde pending/abandoned, concede un intento extra y registra quién', () => {
  const { eng } = fresh();
  const { fid } = failedOrder(eng, 'M-1');
  eng.requestRetry(fid, DEMO_USER, 'reintento a petición');
  const f = eng.db.failed.find((x) => x.id === fid)!;
  assert.equal(f.status, 'retry_requested');
  assert.equal(f.retry_requested_by, DEMO_USER.userId);
  assert.throws(() => eng.requestRetry(fid, DEMO_USER, null), /estado no reintentable/);
  assert.ok(eng.db.audit.some((a) => a.event_type === 'RETRY_REQUESTED' && a.actor_user_id === DEMO_USER.userId));
});

test('reintento masivo: máx. 100, escalonado y reporta los saltados', () => {
  const { eng } = fresh();
  const a = failedOrder(eng, 'B-1'), b = failedOrder(eng, 'B-2');
  assert.throws(() => eng.requestRetryBulk(Array.from({ length: BULK_RETRY_MAX + 1 }, (_, i) => `x${i}`), DEMO_USER, null), /máximo 100/);
  assert.throws(() => eng.requestRetryBulk([], DEMO_USER, null), /vacía/);
  eng.requestRetry(b.fid, DEMO_USER, null); // b ya no es reintentable
  const r = eng.requestRetryBulk([a.fid, b.fid, 'no-existe'], DEMO_USER, null);
  assert.equal(r.requested, 1);
  assert.equal(r.skipped.length, 2);
  assert.ok(r.skipped.every((s) => s.reason.length > 0));
});

test('resolución manual: nota obligatoria, deja quién y cierra el pedido', () => {
  const { eng } = fresh();
  const { order_id, fid } = failedOrder(eng, 'RM-1');
  assert.throws(() => eng.resolveFailureManually(fid, 'discarded', '  ', DEMO_USER), /nota/);
  assert.throws(() => eng.resolveFailureManually(fid, 'discarded', 'abc', DEMO_USER), /nota/);
  eng.resolveFailureManually(fid, 'manually_processed', 'Procesado a mano con la tienda', DEMO_USER);
  const f = eng.db.failed.find((x) => x.id === fid)!;
  assert.equal(f.status, 'resolved');
  assert.equal(f.resolved_by, DEMO_USER.userId);
  assert.equal(eng.db.orders.find((o) => o.id === order_id)!.status, 'processed');
  assert.throws(() => eng.resolveFailureManually(fid, 'discarded', 'otra vez, no debe', DEMO_USER), /no puede resolverse/);
});

test('datos de demostración: coherentes, reproducibles y sin eventos en el futuro', () => {
  const a = buildDemoDb(NOW, 42, () => NOW);
  const b = buildDemoDb(NOW, 42, () => NOW);
  assert.equal(a.db.orders.length, b.db.orders.length);
  assert.deepEqual(a.db.orders.map((o) => [o.external_id, o.status]), b.db.orders.map((o) => [o.external_id, o.status]));

  const main = a.db.orders.filter((o) => o.organization_id === ORG_MAIN);
  assert.ok(main.length >= 400 && main.length < 430, `pedidos: ${main.length}`);
  assert.ok(a.db.audit.every((e) => Date.parse(e.created_at) <= NOW), 'ningún evento en el futuro');
  assert.ok(a.db.orders.every((o) => Date.parse(o.received_at) <= NOW));

  // claves únicas
  const keys = a.db.orders.map((o) => `${o.organization_id}|${o.source}|${o.external_id}`);
  assert.equal(new Set(keys).size, keys.length);
  // un caso abierto por pedido
  const open = a.db.failed.filter((f) => f.status !== 'resolved').map((f) => f.order_id);
  assert.equal(new Set(open).size, open.length);
  // un RECEIVED por pedido
  for (const o of a.db.orders) {
    assert.equal(a.db.audit.filter((e) => e.order_id === o.id && e.event_type === 'ORDER_RECEIVED').length, 1);
  }
  // hay casos en cada estado del ciclo de vida
  const st = new Set(a.db.failed.map((f) => f.status));
  for (const s of ['pending', 'retrying', 'abandoned', 'resolved'] as const) assert.ok(st.has(s), `falta estado ${s}`);
  assert.ok(a.db.failed.some((f) => f.abandoned_reason === 'max_retries'));
  assert.ok(a.db.failed.some((f) => f.abandoned_reason === 'permanent_error'));
  assert.equal(a.db.dups.filter((d) => !d.same_payload).length, 3);
  // coherencia pedido ↔ caso
  for (const f of a.db.failed.filter((x) => x.status === 'abandoned' || x.status === 'pending' || x.status === 'retry_requested')) {
    assert.equal(a.db.orders.find((o) => o.id === f.order_id)!.status, 'failed');
  }
});
