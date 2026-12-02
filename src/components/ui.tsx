import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type {
  AlertSeverity, ErrorClass, FailedStatus, HealthStatus, OrderStatus,
} from '../data/types';
import {
  errorClassLabel, failedStatusLabel, healthLabel, orderStatusLabel, severityLabel, es,
} from '../i18n/es';
import { failedTone, healthTone, orderTone, severityTone, type Tone } from '../lib/status-map';
import { formatDateTime, formatRelative } from '../lib/format';
import { useToast } from '../app/context';

// ---------- iconos (SVG propios, trazo 1.75) ----------
const PATHS: Record<string, string> = {
  overview: 'M3 12l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  orders: 'M4 6h16M4 12h16M4 18h10',
  errors: 'M12 9v4m0 4h.01M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z',
  alerts: 'M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0',
  integrations: 'M9 7V3m6 4V3M7 7h10v5a5 5 0 01-10 0V7zm5 10v4',
  reports: 'M4 20V10m6 10V4m6 16v-7m4 7H2',
  audit: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
  team: 'M17 20v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2m18 0v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8M10 10a4 4 0 100-8 4 4 0 000 8z',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-3a7.4 7.4 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14.5 3h-4l-.4 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 000 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2l.4 2.6h4l.4-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
  platform: 'M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6',
  search: 'M21 21l-4.3-4.3M11 18a7 7 0 100-14 7 7 0 000 14z',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  sun: 'M12 17a5 5 0 100-10 5 5 0 000 10zM12 1v2m0 18v2M4.2 4.2l1.4 1.4m12.8 12.8l1.4 1.4M1 12h2m18 0h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z',
  check: 'M5 13l4 4L19 7',
  x: 'M6 6l12 12M18 6L6 18',
  warn: 'M12 9v4m0 4h.01',
  dup: 'M8 8h12v12H8zM4 16V4h12',
  chevron: 'M9 6l6 6-6 6',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  lock: 'M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z',
  external: 'M14 3h7v7m0-7L10 14M19 14v6H4V5h6',
};

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name] ?? PATHS.more} />
    </svg>
  );
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="4" fill="currentColor" />
      <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M16 12V5M12.5 18.5L6 23M19.5 18.5L26 23" />
      </g>
      <g fill="none" stroke="currentColor" strokeWidth="2"><circle cx="16" cy="4" r="2" /><circle cx="5" cy="24" r="2" /><circle cx="27" cy="24" r="2" /></g>
    </svg>
  );
}

// ---------- insignias ----------
export function Badge({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return <span className={`badge tone-${tone}`} title={title}><i className="dot" aria-hidden="true" />{children}</span>;
}
export const StatusBadge = ({ status }: { status: OrderStatus }) => <Badge tone={orderTone[status]}>{orderStatusLabel[status]}</Badge>;
export const FailedBadge = ({ status }: { status: FailedStatus }) => <Badge tone={failedTone[status]}>{failedStatusLabel[status]}</Badge>;
export const SeverityBadge = ({ severity }: { severity: AlertSeverity }) => <Badge tone={severityTone[severity]}>{severityLabel[severity]}</Badge>;
export const HealthBadge = ({ status }: { status: HealthStatus }) => <Badge tone={healthTone[status]}>{healthLabel[status]}</Badge>;
export const ErrorClassBadge = ({ cls }: { cls: ErrorClass }) => (
  <Badge tone={cls === 'permanent' ? 'red' : cls === 'transient' ? 'amber' : 'slate'}>{errorClassLabel[cls]}</Badge>
);

// ---------- identificadores y fechas ----------
export function CopyableId({ value, label }: { value: string; label?: string }) {
  const toast = useToast();
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); toast.push('ok', `${es.common.copied}: ${value}`); }
    catch { toast.push('error', 'No se pudo copiar'); }
  };
  return (
    <span className="copyable">
      <code className="mono">{label ?? value}</code>
      <button type="button" className="icon-btn" onClick={copy} aria-label={`${es.common.copy} ${value}`} title={es.common.copy}>
        <Icon name="copy" size={14} />
      </button>
    </span>
  );
}

export function RelativeTime({ iso, tz }: { iso: string | null | undefined; tz: string }) {
  if (!iso) return <span className="muted">{es.common.none}</span>;
  return <time dateTime={iso} title={`${formatDateTime(iso, tz)} (${new Date(iso).toISOString()})`}>{formatRelative(iso)}</time>;
}

// ---------- estados de interfaz ----------
export function Skeleton({ h = 14, w = '100%' }: { h?: number; w?: number | string }) {
  return <span className="skeleton" style={{ height: h, width: w }} aria-hidden="true" />;
}

export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="table-skel" role="status" aria-label={es.common.loading}>
      {Array.from({ length: rows }, (_, r) => (
        <div className="skel-row" key={r}>{Array.from({ length: cols }, (_, c) => <Skeleton key={c} w={c === 0 ? '30%' : '15%'} />)}</div>
      ))}
    </div>
  );
}

export function EmptyState({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="state empty" role="status">
      <div className="state-icon"><Icon name="orders" size={22} /></div>
      <h3>{title}</h3>
      {text && <p className="muted">{text}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return (
    <div className="state error" role="alert">
      <div className="state-icon"><Icon name="errors" size={22} /></div>
      <h3>{es.common.errorTitle}</h3>
      <p className="muted">{error.message}</p>
      {onRetry && <button type="button" className="btn" onClick={onRetry}>{es.common.retry}</button>}
    </div>
  );
}

export function ForbiddenState({ mfa }: { mfa?: boolean }) {
  return (
    <div className="state" role="alert">
      <div className="state-icon"><Icon name="lock" size={22} /></div>
      <h3>{es.common.forbidden}</h3>
      <p className="muted">{mfa ? es.common.mfaRequired : es.common.forbiddenHelp}</p>
    </div>
  );
}

export function ComingSoon({ title }: { title: string }) {
  return (
    <div className="page">
      <h1>{title}</h1>
      <div className="state">
        <div className="state-icon"><Icon name="reports" size={22} /></div>
        <h3>{es.common.comingSoon}</h3>
        <p className="muted">{es.common.comingSoonHelp}</p>
      </div>
    </div>
  );
}

// ---------- tarjetas KPI ----------
export interface DeltaInfo { text: string; dir: 'up' | 'down' | 'flat' | 'none'; good: boolean | null }

export function KpiCard(props: {
  label: string; value: string; sub?: string; delta?: DeltaInfo; to?: string; help?: string; tone?: Tone;
}) {
  const { label, value, sub, delta, help, tone } = props;
  return (
    <div className={`kpi ${tone ? `kpi-${tone}` : ''}`}>
      <div className="kpi-label">{label}{help && <span className="help" title={help} aria-label={help}>?</span>}</div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-foot">
        {delta && (
          <span className={`delta ${delta.dir} ${delta.good === null ? '' : delta.good ? 'good' : 'bad'}`} title={es.overview.vsPrevious}>
            {delta.dir === 'up' ? '▲' : delta.dir === 'down' ? '▼' : '•'} {delta.text}
          </span>
        )}
        {sub && <span className="muted">{sub}</span>}
      </div>
    </div>
  );
}

// ---------- diálogos ----------
export function Dialog(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const { title, onClose, children, footer, wide } = props;
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('textarea, input, select, button.btn.primary, button');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && ref.current) {
        const f = [...ref.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), textarea, input, select')];
        if (f.length === 0) return;
        const a = f[0] as HTMLElement, z = f[f.length - 1] as HTMLElement;
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus(); };
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id} ref={ref}>
        <h2 id={id}>{title}</h2>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Confirmación con consecuencias; `typeWord` exige escribir una palabra (acciones críticas). */
export function ConfirmDialog(props: {
  title: string; children: ReactNode; confirmLabel?: string; danger?: boolean; typeWord?: string;
  requireNote?: boolean; noteLabel?: string; busy?: boolean;
  onConfirm: (note: string) => void; onClose: () => void;
}) {
  const { title, children, confirmLabel = es.common.confirm, danger, typeWord, requireNote, noteLabel, busy, onConfirm, onClose } = props;
  const [word, setWord] = useState('');
  const [note, setNote] = useState('');
  const okWord = !typeWord || word === typeWord;
  const okNote = !requireNote || note.trim().length >= 5;
  return (
    <Dialog title={title} onClose={onClose} footer={
      <>
        <button type="button" className="btn" onClick={onClose}>{es.common.cancel}</button>
        <button type="button" className={`btn ${danger ? 'danger' : 'primary'}`} disabled={!okWord || !okNote || busy}
          onClick={() => onConfirm(note.trim())}>{busy ? es.common.loading : confirmLabel}</button>
      </>
    }>
      <div className="stack">
        {children}
        {requireNote && (
          <label className="field"><span>{noteLabel ?? es.errors.noteLabel}</span>
            <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        )}
        {typeWord && (
          <label className="field"><span>{es.errors.discardHelp}</span>
            <input value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />
          </label>
        )}
      </div>
    </Dialog>
  );
}

export function Toasts() {
  const { items, dismiss } = useToastItems();
  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
          <span>{t.text}</span>
          <button type="button" className="icon-btn" aria-label={es.common.close} onClick={() => dismiss(t.id)}><Icon name="x" size={14} /></button>
        </div>
      ))}
    </div>
  );
}
function useToastItems() { const t = useToast(); return { items: t.items, dismiss: t.dismiss }; }

// ---------- JSON ----------
export function JsonViewer({ value, maxHeight = 360 }: { value: unknown; maxHeight?: number }) {
  const text = JSON.stringify(value, null, 2);
  return (
    <div className="json">
      <div className="json-bar"><CopyableId value={text} label="Copiar JSON" /></div>
      <pre className="mono" style={{ maxHeight }} tabIndex={0}>{text}</pre>
    </div>
  );
}

function flatten(v: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (v !== null && typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) flatten(x, prefix ? `${prefix}.${k}` : k, out);
  } else out[prefix] = JSON.stringify(v);
  return out;
}

/** Compara dos JSON campo a campo y resalta las diferencias. */
export function DiffViewer({ a, b, labelA, labelB }: { a: unknown; b: unknown; labelA: string; labelB: string }) {
  const fa = flatten(a), fb = flatten(b);
  const keys = [...new Set([...Object.keys(fa), ...Object.keys(fb)])].sort();
  return (
    <div className="table-wrap">
      <table className="table diff">
        <thead><tr><th>Campo</th><th>{labelA}</th><th>{labelB}</th></tr></thead>
        <tbody>
          {keys.map((k) => {
            const diff = fa[k] !== fb[k];
            return (
              <tr key={k} className={diff ? 'changed' : ''}>
                <td className="mono">{k}</td><td className="mono">{fa[k] ?? '∅'}</td><td className="mono">{fb[k] ?? '∅'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Tabs<T extends string>(props: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {props.tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={props.value === t.id}
          className={`tab ${props.value === t.id ? 'active' : ''}`} onClick={() => props.onChange(t.id)}>
          {t.label}{t.count !== undefined && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
