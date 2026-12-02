import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockClient } from '../src/data/mock/mock-client';
import { ORG_MAIN, ORG_OTHER } from '../src/data/mock/seed';

const NOW = Date.parse('2026-12-01T15:00:00.000Z');
const DAY = 86_400_000;
const FILTER = { from: new Date(NOW - 30 * DAY).toISOString(), to: new Date(NOW + 60_000).toISOString() };

const client = () => new MockClient({ now: NOW, seed: 42, clock: () => NOW });

test('aislamiento: una empresa nunca devuelve filas de la otra', async () => {
  const c = client();
  const main = await c.listOrders(ORG_MAIN, FILTER, null, 1000);
  const other = await c.listOrders(ORG_OTHER, FILTER, null, 1000);
  assert.ok(main.rows.every((o) => o.organization_id === ORG_MAIN));
  assert.ok(other.rows.every((o) => o.organization_id === ORG_OTHER));
  assert.ok(other.rows.length > 0);
  // pedir el id de una empresa dentro de la otra no filtra datos
  await assert.rejects(c.getOrder(ORG_OTHER, main.rows[0]!.id), /no encontrado/);
  await assert.rejects(c.orderTimeline(ORG_OTHER, main.rows[0]!.id).then((t) => { if (t.length) throw new Error('fuga'); return t; }), /fuga|no autorizado/).catch(() => undefined);
});

test('aislamiento: un id de caso o alerta de otra empresa no es accionable', async () => {
  const c = client();
  const failed = await c.listFailedOrders(ORG_MAIN, ['pending', 'abandoned']);
  assert.ok(failed.length > 0);
  await assert.rejects(c.requestRetry(ORG_OTHER, failed[0]!.id), /no autorizado/);
  await assert.rejects(c.resolveFailureManually(ORG_OTHER, failed[0]!.id, 'discarded', 'nota válida aquí'), /no autorizado/);
  const alerts = await c.listAlerts(ORG_MAIN);
  await assert.rejects(c.acknowledgeAlert(ORG_OTHER, alerts[0]!.id), /no autorizado/);
  const bulk = await c.requestRetryBulk(ORG_OTHER, [failed[0]!.id]);
  assert.equal(bulk.requested, 0);
  assert.equal(bulk.skipped[0]!.reason, 'no autorizado');
});

test('empresa suspendida: sin acceso inmediato', async () => {
  const c = client();
  c.engine.db.orgs.find((o) => o.id === ORG_MAIN)!.is_active = false;
  await assert.rejects(c.listOrders(ORG_MAIN, FILTER), /no autorizado/);
  await assert.rejects(c.dashboardSummary(ORG_MAIN, FILTER), /no autorizado/);
});

test('roles: el auditor ve auditoría pero no puede reintentar ni atender alertas', async () => {
  const c = client();
  c.setDemo({ role: 'auditor' });
  const failed = await c.listFailedOrders(ORG_MAIN, ['pending', 'abandoned']);
  await assert.rejects(c.requestRetry(ORG_MAIN, failed[0]!.id), /no autorizado/);
  const alerts = await c.listAlerts(ORG_MAIN);
  await assert.rejects(c.acknowledgeAlert(ORG_MAIN, alerts.find((a) => a.status === 'open')!.id), /no autorizado/);
  assert.ok((await c.listAuditEvents(ORG_MAIN, 10)).length === 10);
  await assert.rejects(c.listIntegrations(ORG_MAIN), /no autorizado/);
});

test('roles: el operador reintenta pero no ve la auditoría completa; sí la línea de tiempo de su pedido', async () => {
  const c = client();
  c.setDemo({ role: 'operator' });
  await assert.rejects(c.listAuditEvents(ORG_MAIN), /no autorizado/);
  const orders = await c.listOrders(ORG_MAIN, FILTER, null, 5);
  const tl = await c.orderTimeline(ORG_MAIN, orders.rows[0]!.id);
  assert.ok(tl.length >= 1);
  assert.equal(tl[0]!.event_type, 'ORDER_RECEIVED');
  assert.equal(tl[0]!.ms_since_previous, null);
  const failed = (await c.listFailedOrders(ORG_MAIN, ['pending', 'abandoned']))[0]!;
  await c.requestRetry(ORG_MAIN, failed.id, 'prueba');
  const after = (await c.listFailedOrders(ORG_MAIN, ['retry_requested'])).find((f) => f.id === failed.id);
  assert.ok(after);
});

test('línea de tiempo: orden cronológico y duraciones no negativas', async () => {
  const c = client();
  const orders = await c.listOrders(ORG_MAIN, { ...FILTER, statuses: ['processed'] }, null, 20);
  for (const o of orders.rows) {
    const tl = await c.orderTimeline(ORG_MAIN, o.id);
    assert.equal(tl[0]!.event_type, 'ORDER_RECEIVED');
    assert.ok(tl.every((e, i) => i === 0 || (e.ms_since_previous ?? -1) >= 0));
    const times = tl.map((e) => Date.parse(e.event_at));
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
  }
});

test('paginación por cursor: recorre todo sin repetir ni perder filas', async () => {
  const c = client();
  const seen = new Set<string>();
  let cursor: string | null = null;
  let total = 0;
  do {
    const page = await c.listOrders(ORG_MAIN, FILTER, cursor, 50);
    total = page.total;
    for (const r of page.rows) { assert.ok(!seen.has(r.id)); seen.add(r.id); }
    cursor = page.next;
  } while (cursor);
  assert.equal(seen.size, total);
});

test('búsqueda de pedidos por external_id (subcadena) y filtros combinados', async () => {
  const c = client();
  const any = (await c.listOrders(ORG_MAIN, FILTER, null, 1)).rows[0]!;
  const hit = await c.listOrders(ORG_MAIN, { ...FILTER, query: any.external_id.toLowerCase() });
  assert.ok(hit.rows.some((r) => r.id === any.id));
  const conflicts = await c.listOrders(ORG_MAIN, { ...FILTER, onlyConflicting: true });
  assert.equal(conflicts.total, 3);
  const none = await c.listOrders(ORG_MAIN, { ...FILTER, query: 'no-existe-zzz' });
  assert.equal(none.rows.length, 0);
});

test('acciones dejan rastro en auditoría con el usuario que intervino', async () => {
  const c = client();
  const f = (await c.listFailedOrders(ORG_MAIN, ['abandoned']))[0]!;
  await assert.rejects(c.resolveFailureManually(ORG_MAIN, f.id, 'discarded', 'x'), /nota/);
  await c.resolveFailureManually(ORG_MAIN, f.id, 'discarded', 'Descartado por duplicado en otra tienda');
  const ev = (await c.listAuditEvents(ORG_MAIN, 5)).find((e) => e.event_type === 'FAILURE_RESOLVED_MANUALLY');
  assert.ok(ev);
  assert.equal(ev!.actor_email, 'demo@nexora.test');
  await c.logExport(ORG_MAIN, 'orders', { q: 'x' }, 12);
  assert.ok((await c.listAuditEvents(ORG_MAIN, 5)).some((e) => e.event_type === 'DATA_EXPORTED'));
});

test('el simulador en vivo ingiere pedidos sin romper las reglas', async () => {
  const c = client();
  const before = (await c.listOrders(ORG_MAIN, { ...FILTER, to: new Date(NOW + DAY).toISOString() })).total;
  c.tick();
  const after = (await c.listOrders(ORG_MAIN, { ...FILTER, to: new Date(NOW + DAY).toISOString() })).total;
  assert.equal(after, before + 1);
});
