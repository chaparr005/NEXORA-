import { useMemo } from 'react';
import { Link, useUrlParams } from '../../lib/router';
import { useClient, useLive, useOrg, useQuery } from '../../app/context';
import { BarList } from '../../components/charts';
import { TimeSeriesChart } from '../../components/charts';
import {
  Badge, EmptyState, ErrorState, HealthBadge, KpiCard, RelativeTime, Skeleton, StatusBadge, type DeltaInfo,
} from '../../components/ui';
import { countDelta, previousRange, rateDeltaPoints } from '../../lib/metrics';
import { formatInt, formatRate, formatSeconds } from '../../lib/format';
import { es, orderStatusLabel } from '../../i18n/es';
import { orderTone } from '../../lib/status-map';
import type { DashboardSummary, OrderStatus } from '../../data/types';

const SPANS = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 } as const;
type RangeKey = keyof typeof SPANS;

function pctText(d: number | null): string { return d === null ? '—' : `${d >= 0 ? '+' : ''}${(d * 100).toFixed(0)} %`; }
function ppText(d: number | null): string { return d === null ? '—' : `${d >= 0 ? '+' : ''}${d.toFixed(1).replace('.', ',')} pp`; }

function countDeltaInfo(cur: number, prev: number, upIsGood: boolean | null): DeltaInfo {
  const d = countDelta(cur, prev);
  if (d === null) return { text: '—', dir: 'none', good: null };
  const dir = d > 0 ? 'up' : d < 0 ? 'down' : 'flat';
  return { text: pctText(d), dir, good: dir === 'flat' || upIsGood === null ? null : (dir === 'up') === upIsGood };
}
function rateDeltaInfo(cur: number | null, prev: number | null, upIsGood: boolean): DeltaInfo {
  const d = rateDeltaPoints(cur, prev);
  if (d === null) return { text: '—', dir: 'none', good: null };
  const dir = d > 0 ? 'up' : d < 0 ? 'down' : 'flat';
  return { text: ppText(d), dir, good: dir === 'flat' ? null : (dir === 'up') === upIsGood };
}
function timeDeltaInfo(cur: number | null, prev: number | null): DeltaInfo {
  if (cur === null || prev === null || prev === 0) return { text: '—', dir: 'none', good: null };
  return countDeltaInfo(cur, prev, false);
}

export function Overview() {
  const client = useClient();
  const { orgId, org, tz, can } = useOrg();
  const { tick } = useLive();
  const [p, setP] = useUrlParams({ range: '24h', source: '', integration: '', test: '' });
  const range = (p.range in SPANS ? p.range : '24h') as RangeKey;
  const showTest = p.test === '' ? !!org?.is_test : p.test === '1';

  const win = useMemo(() => {
    const now = Date.now();
    const to = new Date(now + 60_000).toISOString();
    const from = new Date(now - SPANS[range]).toISOString();
    return { from, to, prev: previousRange(from, to) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, tick, orgId]);

  const q = { source: p.source || undefined, integrationId: p.integration || undefined, includeTest: showTest ? undefined : false };
  const base = { from: win.from, to: win.to, ...q };
  const prevQ = { from: win.prev.from, to: win.prev.to, ...q };
  const deps = [client, orgId, win, p.source, p.integration, showTest];

  const cur = useQuery(() => client.dashboardSummary(orgId, base), deps);
  const prev = useQuery(() => client.dashboardSummary(orgId, prevQ), deps);
  const series = useQuery(() => client.ordersTimeseries(orgId, base, range === '24h' ? 'hour' : 'day'), deps);
  const rej = useQuery(() => client.rejectionsByReason(orgId, base), deps);
  const recent = useQuery(() => client.listOrders(orgId, { from: win.from, to: win.to, ...q, includeTest: q.includeTest }, null, 8), deps);
  const sources = useQuery(() => client.listSources(orgId), [client, orgId]);
  const integrations = useQuery(() => (can('view_integrations') ? client.listIntegrations(orgId) : Promise.resolve([])), [client, orgId, tick]);
  const alerts = useQuery(() => (can('view_alerts') ? client.listAlerts(orgId) : Promise.resolve([])), [client, orgId, tick]);

  const s = cur.data;
  const sp = prev.data;
  const attention = (alerts.data ?? []).filter((a) => (a.status === 'open' || a.status === 'acknowledged') && (a.severity === 'critical' || a.severity === 'high'));
  const err = cur.error ?? series.error;

  // Los enlaces arrastran el rango y los filtros activos para que la lista coincida con la tarjeta.
  const carry = (extra: string) => {
    const qs = new URLSearchParams(extra);
    qs.set('range', range);
    if (p.source) qs.set('source', p.source);
    if (p.integration) qs.set('integration', p.integration);
    if (p.test) qs.set('test', p.test);
    return `orders?${qs.toString()}`;
  };

  const kpis: { key: string; label: string; value: string; delta?: DeltaInfo; sub?: string; help?: string; to?: string }[] = s && sp ? [
    { key: 'received', label: es.overview.kpi.received, value: formatInt(s.received), delta: countDeltaInfo(s.received, sp.received, null), to: carry('') },
    { key: 'processed', label: es.overview.kpi.processed, value: formatInt(s.processed), delta: countDeltaInfo(s.processed, sp.processed, true), to: carry('status=processed') },
    { key: 'rejected', label: es.overview.kpi.rejected, value: formatInt(s.rejected), delta: countDeltaInfo(s.rejected, sp.rejected, false), to: carry('status=rejected') },
    { key: 'duplicates', label: es.overview.kpi.duplicates, value: formatInt(s.duplicates), sub: s.conflicting_duplicates ? `${s.conflicting_duplicates} con contenido distinto` : undefined, delta: countDeltaInfo(s.duplicates, sp.duplicates, false), to: carry('dup=1') },
    { key: 'pending', label: es.overview.kpi.pending, value: formatInt(s.pending), delta: countDeltaInfo(s.pending, sp.pending, null), to: carry('status=pending') },
    { key: 'failed', label: es.overview.kpi.failed, value: formatInt(s.failed), delta: countDeltaInfo(s.failed, sp.failed, false), to: carry('status=failed') },
    { key: 'success', label: es.overview.kpi.successRate, value: formatRate(s.success_rate), delta: rateDeltaInfo(s.success_rate, sp.success_rate, true), help: es.overview.successHelp },
    { key: 'rejrate', label: es.overview.kpi.rejectionRate, value: formatRate(s.rejection_rate), delta: rateDeltaInfo(s.rejection_rate, sp.rejection_rate, false) },
    { key: 'avg', label: es.overview.kpi.avgTime, value: formatSeconds(s.avg_processing_seconds), sub: `${es.overview.kpi.p95} ${formatSeconds(s.p95_processing_seconds)}`, delta: timeDeltaInfo(s.avg_processing_seconds, sp.avg_processing_seconds) },
  ] : [];

  const byStatus = (x: DashboardSummary): { label: string; value: number; tone: string }[] => (
    [['processed', x.processed], ['rejected', x.rejected], ['failed', x.failed], ['discarded', x.discarded]] as [OrderStatus, number][]
  ).concat([['received', x.pending]]).map(([st, v]) => ({
    label: st === 'received' ? 'Pendientes (en curso)' : orderStatusLabel[st], value: v, tone: orderTone[st],
  }));

  return (
    <div className="page">
      <div className="page-head"><h1>{es.overview.title}</h1></div>

      <div className="filters" role="group" aria-label="Filtros">
        <div className="seg" role="group" aria-label="Rango de fechas">
          {(Object.keys(SPANS) as RangeKey[]).map((r) => (
            <button key={r} type="button" className={`seg-btn ${range === r ? 'active' : ''}`} aria-pressed={range === r} onClick={() => setP({ range: r })}>{es.overview.ranges[r]}</button>
          ))}
        </div>
        <label className="field inline"><span className="sr-only">{es.overview.source}</span>
          <select value={p.source} onChange={(e) => setP({ source: e.target.value })} aria-label={es.overview.source}>
            <option value="">{es.overview.source}: {es.common.all}</option>
            {(sources.data ?? []).map((x) => <option key={x.id} value={x.source_key}>{x.source_key}</option>)}
          </select>
        </label>
        {can('view_integrations') && (
          <label className="field inline"><span className="sr-only">{es.overview.integration}</span>
            <select value={p.integration} onChange={(e) => setP({ integration: e.target.value })} aria-label={es.overview.integration}>
              <option value="">{es.overview.integration}: {es.common.all}</option>
              {(integrations.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
        )}
        <label className="check"><input type="checkbox" checked={showTest} onChange={(e) => setP({ test: e.target.checked ? '1' : '0' })} />{es.overview.showTest}</label>
        {(p.source || p.integration) && <button type="button" className="btn ghost" onClick={() => setP({ source: '', integration: '' })}>{es.common.clear}</button>}
      </div>

      {err && <ErrorState error={err} onRetry={() => { cur.refetch(); series.refetch(); }} />}

      <section aria-labelledby="att" className="card attention">
        <h2 id="att" className="card-title">{es.overview.attention}</h2>
        {alerts.loading && !alerts.data ? <Skeleton h={18} w="50%" /> : (
          <>
            {attention.length === 0 && !(s && s.open_failures > 0) && <p className="muted">{es.overview.allGood}</p>}
            <ul className="attn-list">
              {attention.map((a) => (
                <li key={a.id}><Link to={`/app/${orgId}/alerts`}><Badge tone={a.severity === 'critical' ? 'redsolid' : 'orange'}>{a.severity === 'critical' ? 'Crítica' : 'Alta'}</Badge> {a.title}</Link></li>
              ))}
              {s && s.open_failures > 0 && (
                <li><Link to={`/app/${orgId}/errors`}><Badge tone="red">{formatInt(s.open_failures)}</Badge> {es.overview.openFailures}</Link>
                  <span className="help" title={es.overview.instantHelp}>?</span></li>
              )}
            </ul>
          </>
        )}
      </section>

      <section className="kpi-grid" aria-label="Indicadores">
        {cur.loading && !cur.data
          ? Array.from({ length: 9 }, (_, i) => <div className="kpi" key={i}><Skeleton h={12} w="50%" /><Skeleton h={28} w="40%" /></div>)
          : s && s.received === 0 && !cur.loading
            ? <div className="span-all"><EmptyState title={es.common.noData} text="No hay pedidos en este periodo. Amplíe el rango o revise la integración." /></div>
            : kpis.map((k) => (
              <Link key={k.key} to={k.to ? `/app/${orgId}/${k.to}` : `/app/${orgId}/overview`} className="kpi-link">
                <KpiCard label={k.label} value={k.value} delta={k.delta} sub={k.sub} help={k.help} />
              </Link>
            ))}
      </section>

      <div className="grid-2">
        <section className="card">
          <h2 className="card-title">{es.overview.series}</h2>
          {series.loading && !series.data ? <Skeleton h={200} /> : <TimeSeriesChart points={series.data ?? []} hourly={range === '24h'} />}
        </section>
        <section className="card">
          <h2 className="card-title">{es.overview.byStatus}</h2>
          {s ? <BarList items={byStatus(s)} total={Math.max(1, s.received)} /> : <Skeleton h={120} />}
          <h2 className="card-title spaced">{es.overview.topRejections}</h2>
          {rej.loading && !rej.data ? <Skeleton h={80} /> : (rej.data ?? []).length === 0
            ? <p className="muted">Sin rechazos en el periodo.</p>
            : <BarList items={(rej.data ?? []).slice(0, 5).map((r) => ({ label: r.rejection_code, value: r.total, tone: 'amber', hint: r.reason_sample }))} />}
        </section>
      </div>

      <div className="grid-2">
        {can('view_integrations') && (
          <section className="card">
            <h2 className="card-title">{es.overview.integrations}</h2>
            <ul className="mini-list">
              {(integrations.data ?? []).map((i) => (
                <li key={i.id}><span>{i.name}</span><HealthBadge status={i.health_status} /></li>
              ))}
            </ul>
          </section>
        )}
        <section className="card">
          <h2 className="card-title">{es.overview.recent}</h2>
          {recent.loading && !recent.data ? <Skeleton h={120} /> : (recent.data?.rows ?? []).length === 0
            ? <p className="muted">{es.common.noResults}</p>
            : (
              <ul className="mini-list">
                {(recent.data?.rows ?? []).map((o) => (
                  <li key={o.id}>
                    <Link to={`/app/${orgId}/orders/${o.id}`} className="mono">{o.external_id}</Link>
                    <span className="muted"><RelativeTime iso={o.received_at} tz={tz} /></span>
                    <StatusBadge status={o.status} />
                  </li>
                ))}
              </ul>
            )}
        </section>
      </div>
    </div>
  );
}
