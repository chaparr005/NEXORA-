import { useMemo, useState } from 'react';
import { Link, navigate, useUrlParams } from '../../lib/router';
import { useClient, useLive, useOrg, useQuery, useToast } from '../../app/context';
import { EmptyState, ErrorState, Icon, RelativeTime, StatusBadge, TableSkeleton } from '../../components/ui';
import { es, orderStatusLabel } from '../../i18n/es';
import { formatDuration } from '../../lib/format';
import { CLIENT_EXPORT_MAX_ROWS, toCsv } from '../../lib/csv';
import type { Order, OrderFilters, OrderStatus } from '../../data/types';

const SPANS: Record<string, number> = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 };
const ALL_STATUSES: OrderStatus[] = ['received', 'validated', 'processing', 'processed', 'rejected', 'failed', 'discarded'];
const PAGE = 25;

function parseStatuses(v: string): OrderStatus[] | undefined {
  if (!v) return undefined;
  if (v === 'pending') return ['received', 'validated', 'processing'];
  const list = v.split(',').filter((x): x is OrderStatus => (ALL_STATUSES as string[]).includes(x));
  return list.length ? list : undefined;
}

export function OrdersPage() {
  const client = useClient();
  const { orgId, org, tz, can } = useOrg();
  const { tick } = useLive();
  const toast = useToast();
  const [p, setP] = useUrlParams({ range: '24h', status: '', source: '', integration: '', q: '', dup: '', conflict: '', openfail: '', test: '' });
  const [cursor, setCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<(string | null)[]>([]);
  const range = p.range in SPANS ? p.range : '24h';
  const showTest = p.test === '' ? !!org?.is_test : p.test === '1';

  const win = useMemo(() => {
    const now = Date.now();
    return { from: new Date(now - SPANS[range]!).toISOString(), to: new Date(now + 60_000).toISOString() };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, tick, orgId]);

  const filters: OrderFilters = {
    ...win, statuses: parseStatuses(p.status), source: p.source || undefined, integrationId: p.integration || undefined,
    query: p.q || undefined, onlyWithDuplicates: p.dup === '1', onlyConflicting: p.conflict === '1',
    onlyOpenFailure: p.openfail === '1', includeTest: showTest ? undefined : false,
  };
  const key = JSON.stringify([win, p, cursor]);
  const res = useQuery(() => client.listOrders(orgId, filters, cursor, PAGE), [client, orgId, key]);
  const sources = useQuery(() => client.listSources(orgId), [client, orgId]);
  const failedOpen = useQuery(() => client.listFailedOrders(orgId, ['pending', 'retry_requested', 'retrying', 'abandoned']), [client, orgId, tick]);
  const openIds = useMemo(() => new Set((failedOpen.data ?? []).map((f) => f.order_id)), [failedOpen.data]);

  const change = (patch: Partial<typeof p>) => { setCursor(null); setHistory([]); setP(patch); };
  const active = parseStatuses(p.status) ?? [];
  const toggleStatus = (s: OrderStatus) => {
    const next = active.includes(s) ? active.filter((x) => x !== s) : [...active, s];
    change({ status: next.join(',') });
  };
  const hasFilters = !!(p.status || p.source || p.q || p.dup || p.conflict || p.openfail);

  const exportCsv = async () => {
    try {
      const all = await client.listOrders(orgId, filters, null, CLIENT_EXPORT_MAX_ROWS + 1);
      if (all.total > CLIENT_EXPORT_MAX_ROWS) { toast.push('error', 'Exportación grande: use el filtro por fechas.'); return; }
      const rows = all.rows.map((o) => ({
        external_id: o.external_id, source: o.source, status: orderStatusLabel[o.status], received_at_utc: o.received_at,
        processed_at_utc: o.processed_at ?? '', duplicates: o.duplicate_count, conflicting_duplicate: o.has_conflicting_duplicate ? 'sí' : 'no',
        rejection_code: o.rejection_code ?? '', run_id: o.run_id ?? '',
      }));
      const csv = toCsv(rows, Object.keys(rows[0] ?? { external_id: 1 }).map((k) => ({ key: k as keyof (typeof rows)[number] & string, header: k })));
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = `pedidos-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
      URL.revokeObjectURL(url);
      await client.logExport(orgId, 'orders', { ...p }, rows.length);
      toast.push('ok', `${rows.length} filas exportadas`);
    } catch (e) { toast.push('error', e instanceof Error ? e.message : 'No se pudo exportar'); }
  };

  const rows = res.data?.rows ?? [];
  return (
    <div className="page">
      <div className="page-head">
        <h1>{es.orders.title}</h1>
        {can('export_csv') && <button type="button" className="btn" onClick={exportCsv}><Icon name="external" size={16} /> {es.common.export}</button>}
      </div>

      <div className="filters">
        <div className="seg" role="group" aria-label="Rango de fechas">
          {Object.keys(SPANS).map((r) => (
            <button key={r} type="button" className={`seg-btn ${range === r ? 'active' : ''}`} aria-pressed={range === r} onClick={() => change({ range: r })}>
              {es.overview.ranges[r as keyof typeof es.overview.ranges]}
            </button>
          ))}
        </div>
        <input className="search-input" value={p.q} onChange={(e) => change({ q: e.target.value })} placeholder={es.orders.search} aria-label={es.orders.search} />
        <label className="field inline"><span className="sr-only">Fuente</span>
          <select value={p.source} onChange={(e) => change({ source: e.target.value })} aria-label="Fuente">
            <option value="">Fuente: {es.common.all}</option>
            {(sources.data ?? []).map((s) => <option key={s.id} value={s.source_key}>{s.source_key}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={showTest} onChange={(e) => change({ test: e.target.checked ? '1' : '0' })} />{es.common.test}</label>
      </div>
      <div className="chips" role="group" aria-label="Estado">
        {ALL_STATUSES.map((s) => (
          <button key={s} type="button" className={`chip ${active.includes(s) ? 'active' : ''}`} aria-pressed={active.includes(s)} onClick={() => toggleStatus(s)}>{orderStatusLabel[s]}</button>
        ))}
        <span className="sep" />
        <button type="button" className={`chip ${p.dup === '1' ? 'active' : ''}`} aria-pressed={p.dup === '1'} onClick={() => change({ dup: p.dup === '1' ? '' : '1' })}>{es.orders.onlyDuplicates}</button>
        <button type="button" className={`chip ${p.conflict === '1' ? 'active' : ''}`} aria-pressed={p.conflict === '1'} onClick={() => change({ conflict: p.conflict === '1' ? '' : '1' })}>{es.orders.onlyConflicting}</button>
        <button type="button" className={`chip ${p.openfail === '1' ? 'active' : ''}`} aria-pressed={p.openfail === '1'} onClick={() => change({ openfail: p.openfail === '1' ? '' : '1' })}>{es.orders.onlyOpenFailure}</button>
        {hasFilters && <button type="button" className="btn ghost" onClick={() => change({ status: '', source: '', q: '', dup: '', conflict: '', openfail: '' })}>{es.common.clear}</button>}
      </div>

      {res.error && <ErrorState error={res.error} onRetry={res.refetch} />}
      {res.loading && !res.data && <TableSkeleton cols={6} />}
      {res.data && rows.length === 0 && (
        <EmptyState title={hasFilters ? es.common.noResults : es.common.noData}
          text={hasFilters ? undefined : 'No hay pedidos en este periodo.'}
          action={hasFilters ? <button type="button" className="btn" onClick={() => change({ status: '', source: '', q: '', dup: '', conflict: '', openfail: '' })}>{es.common.clear}</button> : undefined} />
      )}
      {rows.length > 0 && (
        <>
          <div className="table-wrap">
            <table className="table responsive">
              <thead><tr>
                <th>{es.orders.cols.external}</th><th>{es.orders.cols.source}</th><th>{es.orders.cols.status}</th>
                <th>{es.orders.cols.received}</th><th>{es.orders.cols.time}</th><th>{es.orders.cols.flags}</th>
              </tr></thead>
              <tbody>
                {rows.map((o: Order) => (
                  <tr key={o.id} className="clickable" onClick={() => navigate(`/app/${orgId}/orders/${o.id}`)}>
                    <td data-label={es.orders.cols.external}><Link to={`/app/${orgId}/orders/${o.id}`} className="mono strong">{o.external_id}</Link></td>
                    <td data-label={es.orders.cols.source} className="mono">{o.source}</td>
                    <td data-label={es.orders.cols.status}><StatusBadge status={o.status} /></td>
                    <td data-label={es.orders.cols.received}><RelativeTime iso={o.received_at} tz={tz} /></td>
                    <td data-label={es.orders.cols.time}>{o.processed_at ? formatDuration(Date.parse(o.processed_at) - Date.parse(o.received_at)) : '—'}</td>
                    <td data-label={es.orders.cols.flags} className="flags">
                      {o.has_conflicting_duplicate && <span className="flag red" title={es.orders.conflictFlag} aria-label={es.orders.conflictFlag}>⚑</span>}
                      {openIds.has(o.id) && <span className="flag amber" title={es.orders.failureFlag} aria-label={es.orders.failureFlag}>⚠</span>}
                      {o.duplicate_count > 0 && <span className="flag muted" title={`${o.duplicate_count} ${es.orders.duplicatesFlag}`}>×{o.duplicate_count}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <span className="muted">{res.data?.total ?? 0} {es.common.rows}</span>
            <div>
              <button type="button" className="btn" disabled={history.length === 0}
                onClick={() => { const h = [...history]; const prev = h.pop() ?? null; setHistory(h); setCursor(prev); }}>{es.common.prev}</button>
              <button type="button" className="btn" disabled={!res.data?.next}
                onClick={() => { setHistory([...history, cursor]); setCursor(res.data?.next ?? null); }}>{es.common.next}</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
