import { useState } from 'react';
import { Link } from '../../lib/router';
import { useClient, useLive, useOrg, useQuery, useToast } from '../../app/context';
import {
  CopyableId, DiffViewer, EmptyState, ErrorClassBadge, ErrorState, FailedBadge, JsonViewer, RelativeTime,
  Skeleton, StatusBadge, Tabs, ConfirmDialog, Badge,
} from '../../components/ui';
import { es, eventLabel, abandonedLabel } from '../../i18n/es';
import { eventFamily, familyTone } from '../../lib/status-map';
import { formatDateTime, formatDuration } from '../../lib/format';
import type { FailedOrder } from '../../data/types';

type Tab = 'summary' | 'payload' | 'normalized' | 'validations' | 'errors' | 'duplicates' | 'audit';

export function OrderDetail({ orderId }: { orderId: string }) {
  const client = useClient();
  const { orgId, tz, can } = useOrg();
  const { tick } = useLive();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('summary');
  const [retry, setRetry] = useState<FailedOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const order = useQuery(() => client.getOrder(orgId, orderId), [client, orgId, orderId, tick]);
  const timeline = useQuery(() => client.orderTimeline(orgId, orderId), [client, orgId, orderId, tick]);
  const dups = useQuery(() => client.listDuplicates(orgId, orderId), [client, orgId, orderId, tick]);
  const fails = useQuery(() => client.listFailedOrders(orgId).then((l) => l.filter((f) => f.order_id === orderId)), [client, orgId, orderId, tick]);

  if (order.error) return <div className="page"><ErrorState error={order.error} onRetry={order.refetch} /></div>;
  const o = order.data;
  if (!o) return <div className="page"><Skeleton h={28} w={260} /><Skeleton h={160} /></div>;
  const failure = (fails.data ?? [])[0];
  const total = o.processed_at ? formatDuration(Date.parse(o.processed_at) - Date.parse(o.received_at)) : es.order.inProgress;
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'summary', label: es.order.tabs.summary }, { id: 'payload', label: es.order.tabs.payload },
    { id: 'normalized', label: es.order.tabs.normalized }, { id: 'validations', label: es.order.tabs.validations },
    { id: 'errors', label: es.order.tabs.errors, count: fails.data?.length }, { id: 'duplicates', label: es.order.tabs.duplicates, count: o.duplicate_count },
    { id: 'audit', label: es.order.tabs.audit },
  ];
  const doRetry = async () => {
    if (!failure) return;
    setBusy(true);
    try { await client.requestRetry(orgId, failure.id); toast.push('ok', 'Reintento solicitado'); setRetry(null); fails.refetch(); }
    catch (e) { toast.push('error', e instanceof Error ? e.message : 'Error'); }
    finally { setBusy(false); }
  };
  const canRetry = !!failure && ['pending', 'abandoned'].includes(failure.status) && can('retry_failures');

  return (
    <div className="page">
      <nav className="crumbs"><Link to={`/app/${orgId}/orders`}>{es.nav.orders}</Link> / <span className="mono">{o.external_id}</span></nav>
      <div className="page-head">
        <h1 className="mono">{o.external_id}</h1><StatusBadge status={o.status} />
        {o.is_test && <Badge tone="slate">{es.org.test}</Badge>}
        {canRetry && <button type="button" className="btn primary" onClick={() => setRetry(failure)}>{es.errors.retryOne}</button>}
      </div>
      {o.has_conflicting_duplicate && <div className="banner warn" role="alert">{es.order.conflictWarning}</div>}
      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {tab === 'summary' && (
        <div className="grid-2">
          <dl className="dl card">
            <dt>{es.order.internalId}</dt><dd><CopyableId value={o.id} /></dd>
            <dt>{es.order.externalId}</dt><dd><CopyableId value={o.external_id} /></dd>
            <dt>{es.order.source}</dt><dd className="mono">{o.source}</dd>
            <dt>{es.order.runId}</dt><dd>{o.run_id ? <CopyableId value={o.run_id} /> : es.common.none}</dd>
            <dt>{es.order.received}</dt><dd>{formatDateTime(o.received_at, tz)}</dd>
            <dt>{es.order.totalTime}</dt><dd>{total}</dd>
            <dt>{es.order.hash}</dt><dd className="mono">{o.payload_hash}</dd>
            {o.rejection_code && (<><dt>{es.order.reason}</dt><dd><span className="mono">{o.rejection_code}</span> — {o.rejection_reason}</dd></>)}
          </dl>
          <div className="card">
            <h3>{es.order.timeline}</h3>
            {timeline.data && timeline.data.length === 0 && <p className="muted">{es.common.none}</p>}
            <ol className="timeline">
              {(timeline.data ?? []).map((t, i) => (
                <li key={i} className={`tone-${familyTone[eventFamily(t.event_type)]}`}>
                  <div className="strong">{eventLabel[t.event_type]}</div>
                  <div className="muted">{formatDateTime(t.event_at, tz)} · {t.actor_label}
                    {t.ms_since_previous !== null && ` · +${formatDuration(t.ms_since_previous)} ${es.order.stepFromPrev}`}</div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
      {tab === 'payload' && (o.payload_purged_at ? <EmptyState title={es.order.purged} /> : <JsonViewer value={o.payload} />)}
      {tab === 'normalized' && (o.normalized ? <JsonViewer value={o.normalized} /> : <EmptyState title={es.order.noNormalized} />)}
      {tab === 'validations' && (!o.validation_result ? <EmptyState title={es.order.noValidations} /> : (
        <ul className="checks">
          {o.validation_result.checks.map((c) => (
            <li key={c.rule} className={c.passed ? 'ok' : 'bad'}>
              <span aria-hidden>{c.passed ? '✓' : '✕'}</span> <span className="mono">{c.rule}</span>
              <span className="muted"> {c.passed ? es.order.passed : es.order.notPassed}{c.message ? ` — ${c.message}` : ''}</span>
            </li>
          ))}
        </ul>
      ))}
      {tab === 'errors' && (!failure ? <EmptyState title={es.order.noFailure} /> : <FailureBlock f={failure} />)}
      {tab === 'duplicates' && (
        !dups.data || dups.data.length === 0 ? <EmptyState title={es.order.noDuplicates} /> : (
          <div className="stack">
            {dups.data.map((d) => (
              <div className="card" key={d.id}>
                <div className="row"><strong>{es.order.duplicateAttempt}</strong> <RelativeTime iso={d.received_at} tz={tz} />
                  <Badge tone={d.same_payload ? 'slate' : 'red'}>{d.same_payload ? es.order.same : es.order.differs}</Badge></div>
                {!d.same_payload && d.payload && <DiffViewer a={o.payload} b={d.payload} labelA={es.order.original} labelB={es.order.duplicateAttempt} />}
              </div>
            ))}
          </div>
        )
      )}
      {tab === 'audit' && (
        <ol className="timeline">
          {(timeline.data ?? []).map((t, i) => (
            <li key={i}><span className="strong">{eventLabel[t.event_type]}</span> <span className="muted">{formatDateTime(t.event_at, tz)}</span>
              <JsonViewer value={t.details} maxHeight={140} /></li>
          ))}
        </ol>
      )}

      {retry && (
        <ConfirmDialog title={es.errors.retryConfirmTitle} confirmLabel={es.errors.retryOne} busy={busy} onClose={() => setRetry(null)} onConfirm={doRetry}>
          <p>{es.errors.retryConfirmBody}</p>
          {retry.status === 'abandoned' && <p className="muted">{es.errors.extraAttempt}</p>}
        </ConfirmDialog>
      )}
    </div>
  );
}

function FailureBlock({ f }: { f: FailedOrder }) {
  const client = useClient();
  const { orgId, tz } = useOrg();
  const att = useQuery(() => client.listAttempts(orgId, f.id), [client, orgId, f.id]);
  return (
    <div className="stack">
      <div className="card">
        <div className="row"><FailedBadge status={f.status} /><ErrorClassBadge cls={f.error_class} />
          {f.abandoned_reason && <Badge tone="orange">{abandonedLabel[f.abandoned_reason]}</Badge>}</div>
        <p><span className="mono">{f.error_code ?? '—'}</span> · {f.stage}</p>
        <p className="muted">{f.error_message}</p>
        <p className="muted">{es.errors.attemptsOf.replace('{n}', String(f.retry_count)).replace('{m}', String(f.max_retries))}</p>
        {f.resolution_note && <p>{es.errors.resolution}: {f.resolution_note}</p>}
      </div>
      <h3>{es.errors.history}</h3>
      <div className="table-wrap"><table className="table"><tbody>
        {(att.data ?? []).map((a) => (
          <tr key={a.id}><td>#{a.attempt_no}</td><td>{es.errors.triggers[a.trigger_type]}</td><td>{es.errors.outcomes[a.outcome]}</td>
            <td className="mono">{a.error_code ?? ''}</td><td>{formatDateTime(a.started_at, tz)}</td></tr>
        ))}
      </tbody></table></div>
    </div>
  );
}
