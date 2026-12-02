import { useState } from 'react';
import { Link, useUrlParams } from '../../lib/router';
import { useClient, useLive, useOrg, useQuery, useToast } from '../../app/context';
import { ConfirmDialog, EmptyState, ErrorState, ForbiddenState, RelativeTime, SeverityBadge, Skeleton, Tabs, Badge } from '../../components/ui';
import { alertStatusLabel, alertTypeLabel, es } from '../../i18n/es';
import { severityRank } from '../../lib/status-map';
import type { Alert } from '../../data/types';

export function AlertsPage() {
  const client = useClient();
  const { orgId, can, tz } = useOrg();
  const { tick } = useLive();
  const toast = useToast();
  const [p, setP] = useUrlParams({ tab: 'active' });
  const [target, setTarget] = useState<Alert | null>(null);
  const q = useQuery(() => client.listAlerts(orgId), [client, orgId, tick]);
  if (!can('view_alerts')) return <ForbiddenState />;
  if (q.error) return <div className="page"><ErrorState error={q.error} onRetry={q.refetch} /></div>;
  const active = p.tab !== 'closed';
  const list = (q.data ?? []).filter((a) => (a.status === 'open' || a.status === 'acknowledged') === active)
    .sort((a, b) => severityRank[b.severity] - severityRank[a.severity] || b.last_seen_at.localeCompare(a.last_seen_at));
  const act = async (fn: () => Promise<void>, ok: string) => {
    try { await fn(); toast.push('ok', ok); setTarget(null); q.refetch(); }
    catch (e) { toast.push('error', e instanceof Error ? e.message : 'Error'); }
  };
  const handle = can('handle_alerts');
  return (
    <div className="page">
      <div className="page-head"><h1>{es.alerts.title}</h1></div>
      <p className="muted">{es.alerts.dedupeHelp} {es.alerts.external}.</p>
      <Tabs tabs={[{ id: 'active', label: es.alerts.active }, { id: 'closed', label: es.alerts.closed }]} value={active ? 'active' : 'closed'} onChange={(t) => setP({ tab: t })} />
      {q.loading && !q.data && <Skeleton h={90} />}
      {q.data && list.length === 0 && <EmptyState title={es.alerts.empty} />}
      <div className="stack">
        {list.map((a) => (
          <article className="card alert-card" key={a.id}>
            <div className="row"><SeverityBadge severity={a.severity} /><Badge tone="slate">{alertTypeLabel[a.alert_type]}</Badge>
              <Badge tone="indigo">{alertStatusLabel[a.status]}</Badge></div>
            <h3>{a.title}</h3>
            {a.description && <p>{a.description}</p>}
            <p className="muted">{es.alerts.occurred.replace('{n}', String(a.occurrence_count))} · <RelativeTime iso={a.last_seen_at} tz={tz} /></p>
            {a.suggested_action && <p><strong>{es.alerts.suggested}:</strong> {a.suggested_action}</p>}
            {a.entity_type === 'order' && a.entity_id && <Link to={`/app/${orgId}/orders/${a.entity_id}`}>{es.alerts.entity}</Link>}
            {a.resolution_note && <p className="muted">{es.alerts.note}: {a.resolution_note}</p>}
            {handle && active && (
              <div className="row">
                {a.status === 'open' && <button type="button" className="btn" onClick={() => act(() => client.acknowledgeAlert(orgId, a.id), 'Alerta tomada')}>{es.alerts.take}</button>}
                <button type="button" className="btn primary" onClick={() => setTarget(a)}>{es.alerts.resolve}</button>
              </div>
            )}
          </article>
        ))}
      </div>
      {target && (
        <ConfirmDialog title={es.alerts.resolve} requireNote noteLabel={es.alerts.note} onClose={() => setTarget(null)}
          onConfirm={(n) => act(() => client.resolveAlert(orgId, target.id, n), 'Alerta atendida')}>
          <p>{target.title}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
