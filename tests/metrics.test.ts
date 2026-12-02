import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bucketKey, computeRejectionsByReason, computeSummary, computeTimeseries, countDelta,
  percentile, previousRange, rateDeltaPoints,
} from '../src/lib/metrics';
import { buildDemoDb, ORG_MAIN } from '../src/data/mock/seed';
import type { Order } from '../src/data/types';

const NOW = Date.parse('2026-12-01T15:00:00.000Z');
const DAY = 86_400_000;

function o(id: string, status: Order['status'], recvOffsetMs: number, procSec?: number, extra: Partial<Order> = {}): Order {
  const received = new Date(NOW - recvOffsetMs).toISOString();
  return {
    id, organization_id: 'o', source: 'S1', external_id: id, status, rejection_code: null, rejection_reason: null,
    validation_result: null, payload: {}, normalized: null, payload_hash: 'h', payload_purged_at: null,
    run_id: null, is_test: false, received_at: received,
    validated_at: null, processing_started_at: null,
    processed_at: procSec === undefined ? null : new Date(NOW - recvOffsetMs + procSec * 1000).toISOString(),
    status_changed_at: received, duplicate_count: 0, last_duplicate_at: null, has_conflicting_duplicate: false, ...extra,
  };
}

const RANGE = { from: new Date(NOW - 7 * DAY).toISOString(), to: new Date(NOW + 1).toISOString() };
const MAP = new Map<string, string | null>([['S1', 'i1'], ['S2', 'i2']]);

test('tasa de éxito y de rechazo EXCLUYEN pendientes del denominador', () => {
  const orders = [
    o('1', 'processed', 1000, 10), o('2', 'processed', 2000, 20), o('3', 'processed', 3000, 30),
    o('4', 'rejected', 4000), o('5', 'failed', 5000),
    o('6', 'received', 6000), o('7', 'processing', 7000), o('8', 'validated', 8000),
  ];
  const s = computeSummary(orders, [], [], [], RANGE, MAP);
  assert.equal(s.received, 8);
  assert.equal(s.pending, 3);
  assert.equal(s.success_rate, 0.6);   // 3 / (3+1+1+0)
  assert.equal(s.rejection_rate, 0.2); // 1 / 5
  assert.equal(s.avg_processing_seconds, 20);
});

test('identidad: recibidos = procesados + rechazados + fallidos + descartados + pendientes', () => {
  const eng = buildDemoDb(NOW, 42, () => NOW);
  const orders = eng.db.orders.filter((x) => x.organization_id === ORG_MAIN);
  const s = computeSummary(orders, eng.db.dups, eng.db.failed, eng.db.alerts,
    { from: new Date(NOW - 30 * DAY).toISOString(), to: new Date(NOW + 1000).toISOString() }, MAP);
  assert.equal(s.received, s.processed + s.rejected + s.failed + s.discarded + s.pending);
  assert.ok(s.received >= 400);
  assert.ok(s.success_rate !== null && s.success_rate > 0.5 && s.success_rate < 1);
  assert.equal(s.conflicting_duplicates, 3);
});

test('sin datos: tasas y tiempos son null (se muestran como "—"), no ceros ficticios', () => {
  const s = computeSummary([], [], [], [], RANGE, MAP);
  assert.equal(s.success_rate, null);
  assert.equal(s.rejection_rate, null);
  assert.equal(s.avg_processing_seconds, null);
  assert.equal(s.p95_processing_seconds, null);
});

test('open_failures y active_alerts son instantáneas: no dependen del rango', () => {
  const eng = buildDemoDb(NOW, 42, () => NOW);
  const tiny = { from: new Date(NOW - 1000).toISOString(), to: new Date(NOW + 1000).toISOString() };
  const s = computeSummary(eng.db.orders, eng.db.dups, eng.db.failed, eng.db.alerts, tiny, MAP);
  const open = eng.db.failed.filter((f) => f.status !== 'resolved').length;
  assert.equal(s.open_failures, open);
  assert.ok(open > 0);
});

test('filtros por fuente e integración', () => {
  const orders = [o('1', 'processed', 1000, 5), o('2', 'processed', 2000, 5, { source: 'S2' })];
  assert.equal(computeSummary(orders, [], [], [], { ...RANGE, source: 'S2' }, MAP).received, 1);
  assert.equal(computeSummary(orders, [], [], [], { ...RANGE, integrationId: 'i1' }, MAP).received, 1);
  assert.equal(computeSummary(orders, [], [], [], { ...RANGE, includeTest: false }, MAP).received, 2);
  const withTest = [...orders, o('3', 'processed', 3000, 5, { is_test: true })];
  assert.equal(computeSummary(withTest, [], [], [], { ...RANGE, includeTest: false }, MAP).received, 2);
  assert.equal(computeSummary(withTest, [], [], [], RANGE, MAP).received, 3);
});

test('rango inválido o mayor a 400 días se rechaza', () => {
  assert.throws(() => computeSummary([], [], [], [], { from: RANGE.to, to: RANGE.from }, MAP), /inválido/);
  assert.throws(() => computeSummary([], [], [], [], { from: new Date(NOW - 401 * DAY).toISOString(), to: RANGE.to }, MAP), /400/);
});

test('percentil: interpolación lineal como percentile_cont', () => {
  assert.equal(percentile([], 0.95), null);
  assert.equal(percentile([10], 0.95), 10);
  assert.equal(percentile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(percentile([0, 100], 0.95), 95);
});

test('periodo anterior: misma duración e inmediatamente previo', () => {
  const p = previousRange('2026-11-10T00:00:00.000Z', '2026-11-20T00:00:00.000Z');
  assert.equal(p.to, '2026-11-10T00:00:00.000Z');
  assert.equal(p.from, '2026-10-31T00:00:00.000Z');
});

test('deltas: conteos en %, tasas en puntos porcentuales, previo 0 → null', () => {
  assert.equal(countDelta(120, 100), 0.2);
  assert.equal(countDelta(50, 100), -0.5);
  assert.equal(countDelta(5, 0), null);
  assert.equal(rateDeltaPoints(0.9, 0.85), 5);
  assert.equal(rateDeltaPoints(0.8, 0.85), -5);
  assert.equal(rateDeltaPoints(null, 0.85), null);
});

test('serie temporal: los buckets suman exactamente los recibidos', () => {
  const eng = buildDemoDb(NOW, 42, () => NOW);
  const orders = eng.db.orders.filter((x) => x.organization_id === ORG_MAIN);
  const f = { from: new Date(NOW - 30 * DAY).toISOString(), to: new Date(NOW + 1000).toISOString() };
  for (const b of ['hour', 'day', 'week', 'month'] as const) {
    const ts = computeTimeseries(orders, f, MAP, b, 'America/Bogota');
    assert.equal(ts.reduce((a, p) => a + p.received, 0), computeSummary(orders, [], [], [], f, MAP).received, b);
    assert.deepEqual(ts.map((p) => p.bucket), [...ts.map((p) => p.bucket)].sort());
  }
});

test('buckets en la zona horaria de la empresa (23:30 en Bogotá ya es otro día en UTC)', () => {
  // 2026-12-01T04:30Z = 2026-11-30 23:30 en Bogotá (UTC-5)
  assert.equal(bucketKey('2026-12-01T04:30:00.000Z', 'day', 'America/Bogota'), '2026-11-30');
  assert.equal(bucketKey('2026-12-01T04:30:00.000Z', 'day', 'UTC'), '2026-12-01');
  assert.equal(bucketKey('2026-12-01T04:30:00.000Z', 'hour', 'America/Bogota'), '2026-11-30T23:00');
  assert.equal(bucketKey('2026-12-02T10:00:00.000Z', 'week', 'UTC'), '2026-11-30'); // lunes
  assert.equal(bucketKey('2026-12-17T10:00:00.000Z', 'month', 'UTC'), '2026-12-01');
});

test('rechazos por motivo: agrupa por código y los porcentajes suman ~100 %', () => {
  const eng = buildDemoDb(NOW, 42, () => NOW);
  const rows = computeRejectionsByReason(eng.db.orders.filter((x) => x.organization_id === ORG_MAIN),
    { from: new Date(NOW - 30 * DAY).toISOString(), to: new Date(NOW + 1000).toISOString() }, MAP);
  assert.ok(rows.length >= 3);
  assert.ok(Math.abs(rows.reduce((a, r) => a + r.pct, 0) - 1) < 0.01);
  assert.deepEqual(rows.map((r) => r.total), [...rows.map((r) => r.total)].sort((a, b) => b - a));
});
