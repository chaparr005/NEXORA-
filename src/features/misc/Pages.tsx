import { useState } from 'react';
import { useClient, useLive, useOrg, useQuery } from '../../app/context';
import { Badge, ComingSoon, EmptyState, ErrorState, ForbiddenState, HealthBadge, RelativeTime, TableSkeleton } from '../../components/ui';
import { actorLabel, es, eventLabel, roleLabel } from '../../i18n/es';
import { formatDateTime } from '../../lib/format';
import type { AuditEventType } from '../../data/types';

export function IntegrationsPage() {
  const client = useClient(); const { orgId, can, tz } = useOrg(); const { tick } = useLive();
  const q = useQuery(() => client.listIntegrations(orgId), [client, orgId, tick]);
  const s = useQuery(() => client.listSources(orgId), [client, orgId]);
  if (!can('view_integrations')) return <ForbiddenState />;
  if (q.error) return <div className="page"><ErrorState error={q.error} onRetry={q.refetch} /></div>;
  return (
    <div className="page">
      <div className="page-head"><h1>{es.integrations.title}</h1></div>
      <p className="muted">{es.integrations.readOnlyNote} {es.integrations.noSecretsNote}</p>
      {!q.data && <TableSkeleton cols={4} />}
      <div className="grid-2">
        {(q.data ?? []).map((i) => (
          <article className="card" key={i.id}>
            <div className="row"><h3>{i.name}</h3><HealthBadge status={i.health_status} />
              <Badge tone={i.is_active ? 'emerald' : 'slate'}>{i.is_active ? es.integrations.active : es.integrations.inactive}</Badge></div>
            <dl className="dl">
              <dt>{es.integrations.provider}</dt><dd>{i.provider}</dd>
              <dt>{es.integrations.lastReceived}</dt><dd><RelativeTime iso={i.last_received_at} tz={tz} /></dd>
              <dt>{es.integrations.lastActivity}</dt><dd><RelativeTime iso={i.last_activity_at} tz={tz} /></dd>
              <dt>{es.integrations.expected}</dt><dd>{i.expected_interval_minutes ?? '—'} {es.integrations.minutes}</dd>
              <dt>{es.integrations.secretOk}</dt><dd>{i.has_secret ? es.integrations.secretOk : es.integrations.secretMissing}</dd>
              <dt>{es.integrations.sources}</dt>
              <dd className="mono">{(s.data ?? []).filter((x) => x.integration_id === i.id).map((x) => x.source_key).join(', ') || es.integrations.noSources}</dd>
              {i.last_error_message && (<><dt>{es.integrations.lastError}</dt><dd>{i.last_error_message}</dd></>)}
            </dl>
          </article>
        ))}
      </div>
    </div>
  );
}

export function AuditPage() {
  const client = useClient(); const { orgId, can, tz } = useOrg(); const { tick } = useLive();
  const [ev, setEv] = useState<'' | AuditEventType>(''); const [text, setText] = useState('');
  const q = useQuery(() => client.listAuditEvents(orgId, 500), [client, orgId, tick]);
  if (!can('view_audit')) return <ForbiddenState />;
  if (q.error) return <div className="page"><ErrorState error={q.error} onRetry={q.refetch} /></div>;
  const t = text.trim().toLowerCase();
  const rows = (q.data ?? []).filter((e) => (!ev || e.event_type === ev) && (!t || `${e.external_id ?? ''} ${e.run_id ?? ''}`.toLowerCase().includes(t)));
  const types = [...new Set((q.data ?? []).map((e) => e.event_type))];
  return (
    <div className="page">
      <div className="page-head"><h1>{es.audit.title}</h1></div>
      <p className="muted">{es.audit.immutable} {es.audit.exportNote}</p>
      <div className="filters">
        <input className="search-input" value={text} onChange={(e) => setText(e.target.value)} placeholder={es.audit.search} aria-label={es.audit.search} />
        <select value={ev} onChange={(e) => setEv(e.target.value as '' | AuditEventType)} aria-label={es.audit.filterEvent}>
          <option value="">{es.audit.filterEvent}: {es.common.all}</option>
          {types.map((x) => <option key={x} value={x}>{eventLabel[x]}</option>)}
        </select>
      </div>
      {!q.data && <TableSkeleton cols={5} />}
      {q.data && rows.length === 0 && <EmptyState title={es.common.noResults} />}
      {rows.length > 0 && (
        <div className="table-wrap"><table className="table responsive">
          <thead><tr>{Object.values(es.audit.cols).map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{rows.slice(0, 200).map((e) => (
            <tr key={e.id}>
              <td data-label={es.audit.cols.date}>{formatDateTime(e.created_at, tz)}</td>
              <td data-label={es.audit.cols.event}>{eventLabel[e.event_type]}</td>
              <td data-label={es.audit.cols.actor}>{e.actor_email ?? actorLabel[e.actor_type] ?? e.actor_type}</td>
              <td data-label={es.audit.cols.order} className="mono">{e.external_id ?? '—'}</td>
              <td data-label={es.audit.cols.run} className="mono">{e.run_id ?? '—'}</td>
            </tr>))}</tbody>
        </table></div>
      )}
    </div>
  );
}

export function TeamPage() {
  const client = useClient(); const { orgId, can } = useOrg();
  const q = useQuery(() => client.listMembers(orgId), [client, orgId]);
  if (!can('view_team')) return <ForbiddenState />;
  if (q.error) return <div className="page"><ErrorState error={q.error} onRetry={q.refetch} /></div>;
  return (
    <div className="page">
      <div className="page-head"><h1>{es.team.title}</h1></div>
      <p className="muted">{es.team.readOnlyNote}</p>
      {!q.data && <TableSkeleton cols={3} />}
      {q.data && (
        <div className="table-wrap"><table className="table responsive">
          <thead><tr>{Object.values(es.team.cols).map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{q.data.map((m) => (
            <tr key={m.user_id}>
              <td data-label={es.team.cols.member}>{m.full_name ?? m.email}<div className="muted">{m.email}</div></td>
              <td data-label={es.team.cols.role}>{roleLabel[m.role]}</td>
              <td data-label={es.team.cols.status}>{es.team.status[m.status]}</td>
            </tr>))}</tbody>
        </table></div>
      )}
    </div>
  );
}

export const ReportsPage = () => <ComingSoon title={es.nav.reports} />;
export const SettingsPage = () => <ComingSoon title={es.nav.settings} />;
export const PlatformPage = () => <ComingSoon title={es.nav.platform} />;
