// Métricas del dashboard. Funciones PURAS: mismas definiciones que
// docs/ARQUITECTURA_v0.2.md §15 y que dashboard_summary() del SQL.
//
//  - Un pedido pertenece al periodo en que se recibió (received_at) y se cuenta por su ESTADO ACTUAL.
//  - pendientes = received | validated | processing.
//  - Los duplicados NO son pedidos: se cuentan por la fecha del intento duplicado.
//  - tasa de éxito  = procesados / (procesados + rechazados + fallidos + descartados)  (excluye pendientes).
//  - tasa de rechazo = rechazados / (mismo denominador).
//  - Tiempo de procesamiento = processed_at - received_at, solo de procesados.

import type {
  Alert, DashboardSummary, DuplicateAttempt, FailedOrder, Order, OrderStatus,
  RejectionReasonRow, TimeseriesPoint,
} from '../data/types';

export const PENDING_STATUSES: readonly OrderStatus[] = ['received', 'validated', 'processing'];

export interface MetricFilters {
  from: string; // inclusivo (ISO)
  to: string; // exclusivo (ISO)
  source?: string;
  integrationId?: string;
  statuses?: OrderStatus[];
  /** false = excluir pedidos is_test. Omitido/true = incluirlos. La UI lo apaga por defecto en empresas reales. */
  includeTest?: boolean;
}

export type SourceIntegrationMap = ReadonlyMap<string, string | null>; // source_key -> integration_id

export const MAX_RANGE_DAYS = 400;

export function assertRange(from: string, to: string): void {
  const f = Date.parse(from);
  const t = Date.parse(to);
  if (Number.isNaN(f) || Number.isNaN(t) || f >= t) throw new Error('Rango de fechas inválido');
  if (t - f > MAX_RANGE_DAYS * 86_400_000) {
    throw new Error(`Rango de fechas inválido (máx. ${MAX_RANGE_DAYS} días)`);
  }
}

function inRange(iso: string, f: MetricFilters): boolean {
  const t = Date.parse(iso);
  return t >= Date.parse(f.from) && t < Date.parse(f.to);
}

function matchesSource(source: string, f: MetricFilters, map: SourceIntegrationMap): boolean {
  if (f.source && source !== f.source) return false;
  if (f.integrationId && map.get(source) !== f.integrationId) return false;
  return true;
}

/** percentile_cont: interpolación lineal. values debe venir ordenado. */
export function percentile(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const a = sorted[lo] as number;
  const b = sorted[hi] as number;
  return a + (b - a) * (idx - lo);
}

const round = (n: number, d: number): number => {
  const k = 10 ** d;
  return Math.round(n * k) / k;
};

export function computeSummary(
  orders: readonly Order[],
  duplicates: readonly DuplicateAttempt[],
  failed: readonly FailedOrder[],
  alerts: readonly Alert[],
  f: MetricFilters,
  map: SourceIntegrationMap,
): DashboardSummary {
  assertRange(f.from, f.to);
  // `includeTest` se decide por el llamador: aquí solo se aplica el filtro de test.
  const scoped = orders.filter(
    (o) =>
      (f.includeTest !== false || !o.is_test) &&
      inRange(o.received_at, f) &&
      matchesSource(o.source, f, map) &&
      (!f.statuses || f.statuses.length === 0 || f.statuses.includes(o.status)),
  );

  const count = (s: OrderStatus) => scoped.filter((o) => o.status === s).length;
  const processed = count('processed');
  const rejected = count('rejected');
  const failedN = count('failed');
  const discarded = count('discarded');
  const pending = scoped.filter((o) => PENDING_STATUSES.includes(o.status)).length;
  const decided = processed + rejected + failedN + discarded;

  const secs = scoped
    .filter((o) => o.status === 'processed' && o.processed_at)
    .map((o) => (Date.parse(o.processed_at as string) - Date.parse(o.received_at)) / 1000)
    .sort((a, b) => a - b);
  const avg = secs.length ? secs.reduce((a, b) => a + b, 0) / secs.length : null;
  const p95 = percentile(secs, 0.95);

  const dups = duplicates.filter(
    (d) => inRange(d.received_at, f) && matchesSource(d.source, f, map),
  );

  return {
    received: scoped.length,
    processed, rejected, failed: failedN, discarded, pending,
    duplicates: dups.length,
    conflicting_duplicates: dups.filter((d) => !d.same_payload).length,
    success_rate: decided ? round(processed / decided, 4) : null,
    rejection_rate: decided ? round(rejected / decided, 4) : null,
    avg_processing_seconds: avg === null ? null : round(avg, 2),
    p95_processing_seconds: p95 === null ? null : round(p95, 2),
    // Instantáneas: no dependen del rango.
    open_failures: failed.filter((x) => x.status !== 'resolved').length,
    active_alerts: alerts.filter((a) => a.status === 'open' || a.status === 'acknowledged').length,
  };
}

/** Periodo anterior de igual duración, inmediatamente previo. */
export function previousRange(from: string, to: string): { from: string; to: string } {
  const f = Date.parse(from);
  const t = Date.parse(to);
  const len = t - f;
  return { from: new Date(f - len).toISOString(), to: new Date(f).toISOString() };
}

/** Delta de CONTEOS en fracción (0.12 = +12 %). Previo = 0 → null (se muestra "—"). */
export function countDelta(current: number, previous: number): number | null {
  return previous === 0 ? null : (current - previous) / previous;
}

/** Delta de TASAS en PUNTOS PORCENTUALES. Si falta alguna → null. */
export function rateDeltaPoints(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null) return null;
  return round((current - previous) * 100, 1);
}

// ---------- series temporales ----------

export type Bucket = 'hour' | 'day' | 'week' | 'month';

function tzParts(iso: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false,
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return { y: get('year'), m: get('month'), d: get('day'), h: hour };
}

/** Clave de bucket en la zona horaria de la empresa (lexicográficamente ordenable). */
export function bucketKey(iso: string, bucket: Bucket, timeZone: string): string {
  const { y, m, d, h } = tzParts(iso, timeZone);
  if (bucket === 'hour') return `${y}-${m}-${d}T${h}:00`;
  if (bucket === 'day') return `${y}-${m}-${d}`;
  if (bucket === 'month') return `${y}-${m}-01`;
  // semana: lunes de esa semana (calendario local)
  const local = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  const dow = (local.getUTCDay() + 6) % 7; // lunes = 0
  local.setUTCDate(local.getUTCDate() - dow);
  return local.toISOString().slice(0, 10);
}

export function computeTimeseries(
  orders: readonly Order[], f: MetricFilters, map: SourceIntegrationMap,
  bucket: Bucket, timeZone: string,
): TimeseriesPoint[] {
  assertRange(f.from, f.to);
  const scoped = orders.filter(
    (o) =>
      (f.includeTest !== false || !o.is_test) &&
      inRange(o.received_at, f) && matchesSource(o.source, f, map),
  );
  const groups = new Map<string, Order[]>();
  for (const o of scoped) {
    const k = bucketKey(o.received_at, bucket, timeZone);
    const arr = groups.get(k);
    if (arr) arr.push(o); else groups.set(k, [o]);
  }
  return [...groups.keys()].sort().map((k) => {
    const g = groups.get(k) as Order[];
    const proc = g.filter((o) => o.status === 'processed' && o.processed_at);
    const avg = proc.length
      ? proc.reduce((a, o) => a + (Date.parse(o.processed_at as string) - Date.parse(o.received_at)) / 1000, 0) / proc.length
      : null;
    return {
      bucket: k,
      received: g.length,
      processed: g.filter((o) => o.status === 'processed').length,
      rejected: g.filter((o) => o.status === 'rejected').length,
      failed: g.filter((o) => o.status === 'failed').length,
      avg_processing_seconds: avg === null ? null : round(avg, 2),
    };
  });
}

export function computeRejectionsByReason(
  orders: readonly Order[], f: MetricFilters, map: SourceIntegrationMap,
): RejectionReasonRow[] {
  const rej = orders.filter(
    (o) =>
      o.status === 'rejected' && (f.includeTest !== false || !o.is_test) &&
      inRange(o.received_at, f) && matchesSource(o.source, f, map),
  );
  const by = new Map<string, { sample: string; n: number }>();
  for (const o of rej) {
    const code = o.rejection_code ?? 'SIN_CODIGO';
    const cur = by.get(code);
    if (cur) cur.n += 1; else by.set(code, { sample: o.rejection_reason ?? '', n: 1 });
  }
  return [...by.entries()]
    .map(([rejection_code, v]) => ({
      rejection_code, reason_sample: v.sample, total: v.n,
      pct: rej.length ? round(v.n / rej.length, 4) : 0,
    }))
    .sort((a, b) => b.total - a.total || a.rejection_code.localeCompare(b.rejection_code));
}
