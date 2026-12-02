import { useMemo, useState } from 'react';
import { Link, useUrlParams } from '../../lib/router';
import { useClient, useLive, useOrg, useQuery, useToast } from '../../app/context';
import { ConfirmDialog, EmptyState, ErrorClassBadge, ErrorState, FailedBadge, ForbiddenState, RelativeTime, TableSkeleton, Tabs } from '../../components/ui';
import { es } from '../../i18n/es';
import type { FailedOrder, FailedStatus } from '../../data/types';

type TabId = 'retrying' | 'pending' | 'abandoned' | 'resolved';
const TAB_STATUS: Record<TabId, FailedStatus[]> = {
  retrying: ['retry_requested', 'retrying'], pending: ['pending'], abandoned: ['abandoned'], resolved: ['resolved'],
};
const sig = (f: FailedOrder) => `${f.stage}|${f.error_code ?? ''}`;

export function ErrorsPage() {
  const client = useClient();
  const { orgId, can, why } = useOrg();
  const { tick } = useLive();
  const toast = useToast();
  const [p, setP] = useUrlParams({ tab: 'pending' });
  const tab = (p.tab in TAB_STATUS ? p.tab : 'pending') as TabId;
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [dlg, setDlg] = useState<null | 'bulk' | 'manual' | 'discard'>(null);
  const [busy, setBusy] = useState(false);
  const all = useQuery(() => client.listFailedOrders(orgId), [client, orgId, tick]);
  const orders = useQuery(() => client.listOrders(orgId, { from: new Date(0).toISOString(), to: new Date(Date.now() + 6e4).toISOString() }, null, 500), [client, orgId, tick]);
  const ext = useMemo(() => new Map((orders.data?.rows ?? []).map((o) => [o.id, o.external_id])), [orders.data]);
  if (!can('view_errors')) return <ForbiddenState />;
  if (all.error) return <div className="page"><ErrorState error={all.error} onRetry={all.refetch} /></div>;
  const list = (all.data ?? []).filter((f) => TAB_STATUS[tab].includes(f.status));
  const count = (t: TabId) => (all.data ?? []).filter((f) => TAB_STATUS[t].includes(f.status)).length;
  const selected = list.filter((f) => sel.has(f.id));
  const sameCause = selected.length > 1 && new Set(selected.map(sig)).size === 1;
  const canAct = can('retry_failures');
  const actionable = (f: FailedOrder) => f.status === 'pending' || f.status === 'abandoned';
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.push('ok', ok); setDlg(null); setSel(new Set()); all.refetch(); }
    catch (e) { toast.push('error', e instanceof Error ? e.message : 'Error'); }
    finally { setBusy(false); }
  };
  const one = selected[0];

  return (
    <div className="page">
      <div className="page-head"><h1>{es.errors.title}</h1></div>
      {!canAct && <div className="banner info">{why('retry_failures') === 'role' ? es.errors.readOnly : es.common.mfaRequired}</div>}
      <Tabs tabs={(Object.keys(TAB_STATUS) as TabId[]).map((t) => ({ id: t, label: es.errors.tabs[t], count: count(t) }))}
        value={tab} onChange={(t) => { setSel(new Set()); setP({ tab: t }); }} />
      {canAct && selected.length > 0 && (
        <div className="bar">
          <span>{selected.length} seleccionados</span>
          <button type="button" className="btn primary" disabled={selected.some((f) => !actionable(f))} onClick={() => setDlg('bulk')}>{es.errors.retryBulk}</button>
          {can('resolve_failures') && selected.length === 1 && <>
            <button type="button" className="btn" onClick={() => setDlg('manual')}>{es.errors.resolveManual}</button>
            <button type="button" className="btn danger" onClick={() => setDlg('discard')}>{es.errors.resolveDiscard}</button></>}
        </div>
      )}
      {all.loading && !all.data && <TableSkeleton cols={6} />}
      {all.data && list.length === 0 && <EmptyState title={es.errors.empty} />}
      {list.length > 0 && (
        <div className="table-wrap">
          <table className="table responsive">
            <thead><tr><th />{[es.errors.cols.order, es.errors.cols.stage, es.errors.cols.cls, es.errors.cols.code, es.errors.cols.attempts, es.errors.cols.next].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>
              {list.map((f) => (
                <tr key={f.id}>
                  <td>{canAct && actionable(f) && <input type="checkbox" aria-label="Seleccionar" checked={sel.has(f.id)} onChange={() => toggle(f.id)} />}</td>
                  <td data-label={es.errors.cols.order}><Link to={`/app/${orgId}/orders/${f.order_id}`} className="mono strong">{ext.get(f.order_id) ?? f.order_id.slice(0, 8)}</Link> <FailedBadge status={f.status} /></td>
                  <td data-label={es.errors.cols.stage}>{f.stage}</td>
                  <td data-label={es.errors.cols.cls}><ErrorClassBadge cls={f.error_class} /></td>
                  <td data-label={es.errors.cols.code} className="mono">{f.error_code ?? '—'}</td>
                  <td data-label={es.errors.cols.attempts}>{f.retry_count}/{f.max_retries}</td>
                  <td data-label={es.errors.cols.next}>{f.next_retry_at ? <RelativeTime iso={f.next_retry_at} tz="UTC" /> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dlg === 'bulk' && (
        <ConfirmDialog title={es.errors.bulkTitle} busy={busy} onClose={() => setDlg(null)}
          onConfirm={() => run(async () => { const r = await client.requestRetryBulk(orgId, selected.map((f) => f.id)); if (r.skipped.length) toast.push('info', `${r.skipped.length} omitidos`); }, es.errors.bulkDone.replace('{n}', String(selected.length)))}>
          <p>{es.errors.bulkBody.replace('{n}', String(selected.length))}</p>
          {sameCause && <p className="banner warn">{es.errors.bulkSameCause}</p>}
          {selected.length > 100 && <p className="banner warn">{es.errors.bulkMax}</p>}
        </ConfirmDialog>
      )}
      {dlg === 'manual' && one && (
        <ConfirmDialog title={es.errors.resolveTitle} requireNote busy={busy} onClose={() => setDlg(null)}
          onConfirm={(n) => run(() => client.resolveFailureManually(orgId, one.id, 'manually_processed', n), 'Caso resuelto')}>
          <p>{es.errors.resolveManual}</p>
        </ConfirmDialog>
      )}
      {dlg === 'discard' && one && (
        <ConfirmDialog title={es.errors.resolveDiscard} danger typeWord={es.errors.discardTypeWord} requireNote busy={busy} onClose={() => setDlg(null)}
          onConfirm={(n) => run(() => client.resolveFailureManually(orgId, one.id, 'discarded', n), 'Pedido descartado')}>
          <p>{es.errors.discardHelp}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
