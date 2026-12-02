import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, navigate } from '../lib/router';
import { useClient, useLive, useOrg, useQuery, useSession, useTheme } from '../app/context';
import { DemoControls } from '../app/DemoControls';
import { Dialog, Icon, Logo, SeverityBadge, StatusBadge, HealthBadge } from './ui';
import { es, roleLabel } from '../i18n/es';
import type { Capability } from '../lib/permissions';
import { formatRelative } from '../lib/format';

interface NavItem { id: string; label: string; icon: string; cap: Capability; badge?: 'failures' | 'alerts' }

export const NAV: NavItem[] = [
  { id: 'overview', label: es.nav.overview, icon: 'overview', cap: 'view_orders' },
  { id: 'orders', label: es.nav.orders, icon: 'orders', cap: 'view_orders' },
  { id: 'errors', label: es.nav.errors, icon: 'errors', cap: 'view_errors', badge: 'failures' },
  { id: 'alerts', label: es.nav.alerts, icon: 'alerts', cap: 'view_alerts', badge: 'alerts' },
  { id: 'integrations', label: es.nav.integrations, icon: 'integrations', cap: 'view_integrations' },
  { id: 'reports', label: es.nav.reports, icon: 'reports', cap: 'view_orders' },
  { id: 'audit', label: es.nav.audit, icon: 'audit', cap: 'view_audit' },
  { id: 'team', label: es.nav.team, icon: 'team', cap: 'view_team' },
  { id: 'settings', label: es.nav.settings, icon: 'settings', cap: 'manage_settings' },
];

/** Instantáneas (no dependen del rango): fallos abiertos y alertas activas. */
function useCounters() {
  const client = useClient();
  const { orgId, can } = useOrg();
  const { tick } = useLive();
  const q = useQuery(async () => {
    if (!can('view_orders')) return null;
    const to = new Date(Date.now() + 60_000).toISOString();
    const from = new Date(Date.now() - 86_400_000).toISOString();
    return client.dashboardSummary(orgId, { from, to });
  }, [client, orgId, tick, can('view_orders')]);
  return { failures: q.data?.open_failures ?? 0, alerts: q.data?.active_alerts ?? 0 };
}

export function Sidebar({ section, isPlatform }: { section: string; isPlatform: boolean }) {
  const { orgId, can } = useOrg();
  const counters = useCounters();
  const items = NAV.filter((n) => can(n.cap));
  return (
    <nav className="sidebar" aria-label="Principal">
      <div className="brand"><Logo /><span>{es.brand}</span></div>
      <ul>
        {items.map((n) => (
          <li key={n.id}>
            <Link to={`/app/${orgId}/${n.id}`} className={`nav-link ${section === n.id ? 'active' : ''}`} aria-label={n.label}>
              <Icon name={n.icon} /><span className="nav-text">{n.label}</span>
              {n.badge && counters[n.badge === 'failures' ? 'failures' : 'alerts'] > 0 && (
                <span className="nav-badge" aria-label={`${counters[n.badge === 'failures' ? 'failures' : 'alerts']} pendientes`}>
                  {counters[n.badge === 'failures' ? 'failures' : 'alerts']}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
      {isPlatform && (
        <div className="nav-section">
          <Link to="/platform" className={`nav-link ${section === 'platform' ? 'active' : ''}`}>
            <Icon name="platform" /><span className="nav-text">{es.nav.platform}</span>
          </Link>
        </div>
      )}
    </nav>
  );
}

export function BottomNav({ section }: { section: string }) {
  const { orgId, can } = useOrg();
  const counters = useCounters();
  const [more, setMore] = useState(false);
  const main = ['overview', 'orders', 'errors', 'alerts'];
  const items = NAV.filter((n) => can(n.cap));
  const primary = items.filter((n) => main.includes(n.id));
  const rest = items.filter((n) => !main.includes(n.id));
  return (
    <>
      <nav className="bottom-nav" aria-label="Navegación móvil">
        {primary.map((n) => (
          <Link key={n.id} to={`/app/${orgId}/${n.id}`} className={`bn-item ${section === n.id ? 'active' : ''}`}>
            <Icon name={n.icon} /><span>{n.label.replace('Centro de ', '')}</span>
            {n.badge && counters[n.badge === 'failures' ? 'failures' : 'alerts'] > 0 && <i className="bn-dot" aria-hidden="true" />}
          </Link>
        ))}
        <button type="button" className="bn-item" onClick={() => setMore(true)}><Icon name="more" /><span>{es.nav.more}</span></button>
      </nav>
      {more && (
        <Dialog title={es.nav.more} onClose={() => setMore(false)}>
          <ul className="more-list">
            {rest.map((n) => (
              <li key={n.id}><Link to={`/app/${orgId}/${n.id}`} className="nav-link" ><Icon name={n.icon} />{n.label}</Link></li>
            ))}
          </ul>
        </Dialog>
      )}
    </>
  );
}

function LiveIndicator() {
  const { lastUpdated } = useLive();
  const [, force] = useState(0);
  useEffect(() => { const t = setInterval(() => force((n) => n + 1), 15_000); return () => clearInterval(t); }, []);
  return (
    <span className="live" title="Los datos se actualizan solos cuando llegan cambios">
      <i className="live-dot" aria-hidden="true" /> {es.header.live} · {es.header.updated.toLowerCase()} {formatRelative(new Date(lastUpdated).toISOString())}
    </span>
  );
}

export function Header(props: { onSearch: () => void; orgName: string }) {
  const { orgId, can } = useOrg();
  const { memberships, session } = useSession();
  const [theme, toggleTheme] = useTheme();
  const counters = useCounters();
  const [menu, setMenu] = useState(false);
  const critical = counters.alerts > 0;
  return (
    <header className="header">
      <div className="header-left">
        <label className="org-switch">
          <span className="sr-only">Empresa</span>
          <select value={orgId} onChange={(e) => navigate(`/app/${e.target.value}/overview`)} aria-label="Empresa">
            {memberships.filter((m) => m.org_active && m.member_status === 'active').map((m) => (
              <option key={m.organization_id} value={m.organization_id}>{m.name}{m.is_test ? ` · ${es.org.test}` : ''}</option>
            ))}
          </select>
        </label>
      </div>
      <button type="button" className="search-trigger" onClick={props.onSearch} aria-label="Búsqueda global">
        <Icon name="search" /><span>{es.header.search}</span><kbd>{es.search.hint}</kbd>
      </button>
      <div className="header-right">
        <LiveIndicator />
        {can('view_alerts') && (
          <Link to={`/app/${orgId}/alerts`} className="icon-btn bell" aria-label={`${es.header.alerts}: ${counters.alerts}`}>
            <Icon name="alerts" />{critical && <span className="bell-count">{counters.alerts}</span>}
          </Link>
        )}
        <button type="button" className="icon-btn" onClick={toggleTheme} aria-label={es.header.theme}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>
        <div className="user-menu">
          <button type="button" className="btn user-btn" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="true">
            <span className="avatar" aria-hidden="true">{(session?.email ?? '?').slice(0, 1).toUpperCase()}</span>
            <span className="user-text">{memberships.find((m) => m.organization_id === orgId) ? roleLabel[memberships.find((m) => m.organization_id === orgId)!.role] : ''}</span>
          </button>
          {menu && (
            <div className="menu" role="menu">
              <div className="menu-head"><strong>{session?.email}</strong><span className="muted small">{session?.aal === 'aal2' ? 'MFA verificado' : 'Sin MFA'}</span></div>
              <DemoControls />
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export function GlobalSearch({ onClose }: { onClose: () => void }) {
  const client = useClient();
  const { orgId, can } = useOrg();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { inputRef.current?.focus(); }, []);
  const ok = debounced.length >= 2;
  const res = useQuery(async () => {
    if (!ok) return null;
    const now = new Date(Date.now() + 60_000).toISOString();
    const from = new Date(Date.now() - 400 * 86_400_000 + 3_600_000).toISOString();
    const [orders, alerts, integrations] = await Promise.all([
      can('view_orders') ? client.listOrders(orgId, { from, to: now, query: debounced }, null, 8) : null,
      can('view_alerts') ? client.listAlerts(orgId) : null,
      can('view_integrations') ? client.listIntegrations(orgId) : null,
    ]);
    const low = debounced.toLowerCase();
    return {
      orders: orders?.rows ?? [],
      alerts: (alerts ?? []).filter((a) => a.title.toLowerCase().includes(low)).slice(0, 5),
      integrations: (integrations ?? []).filter((i) => i.name.toLowerCase().includes(low) || i.provider.includes(low)).slice(0, 5),
    };
  }, [client, orgId, debounced]);
  const total = res.data ? res.data.orders.length + res.data.alerts.length + res.data.integrations.length : 0;
  return (
    <Dialog title="Búsqueda global" onClose={onClose} wide>
      <div className="stack">
        <input ref={inputRef} className="search-input" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder={es.search.placeholder} aria-label={es.search.placeholder} />
        {!ok && <p className="muted">{es.search.minChars}</p>}
        {ok && res.loading && !res.data && <p className="muted">{es.common.loading}</p>}
        {ok && res.data && total === 0 && <p className="muted">{es.search.noResults}</p>}
        {res.data && res.data.orders.length > 0 && (
          <section><h3 className="group-title">Pedidos</h3>
            <ul className="results">{res.data.orders.map((o) => (
              <li key={o.id}><Link to={`/app/${orgId}/orders/${o.id}`} className="result"><span className="mono">{o.external_id}</span><span className="muted">{o.source}</span><StatusBadge status={o.status} /></Link></li>
            ))}</ul></section>
        )}
        {res.data && res.data.alerts.length > 0 && (
          <section><h3 className="group-title">Alertas</h3>
            <ul className="results">{res.data.alerts.map((a) => (
              <li key={a.id}><Link to={`/app/${orgId}/alerts`} className="result"><span>{a.title}</span><SeverityBadge severity={a.severity} /></Link></li>
            ))}</ul></section>
        )}
        {res.data && res.data.integrations.length > 0 && (
          <section><h3 className="group-title">Integraciones</h3>
            <ul className="results">{res.data.integrations.map((i) => (
              <li key={i.id}><Link to={`/app/${orgId}/integrations`} className="result"><span>{i.name}</span><HealthBadge status={i.health_status} /></Link></li>
            ))}</ul></section>
        )}
      </div>
    </Dialog>
  );
}

export function AppShell(props: { section: string; isPlatform: boolean; children: ReactNode }) {
  const [search, setSearch] = useState(false);
  const { org } = useOrg();
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(true); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  const demo = useClient().kind === 'mock';
  const orgName = useMemo(() => org?.name ?? '', [org]);
  return (
    <div className="app">
      <a href="#main" className="skip" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Saltar al contenido</a>
      <Sidebar section={props.section} isPlatform={props.isPlatform} />
      <div className="app-main">
        <Header onSearch={() => setSearch(true)} orgName={orgName} />
        {demo && <div className="demo-banner" role="note">{es.demoBanner}</div>}
        <main id="main" tabIndex={-1}>{props.children}</main>
      </div>
      <BottomNav section={props.section} />
      {search && <GlobalSearch onClose={() => setSearch(false)} />}
    </div>
  );
}
