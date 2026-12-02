import { useEffect, type ReactNode } from 'react';
import { ClientProvider, LiveProvider, OrgProvider, SessionProvider, ToastProvider, useOrg, useSession } from './app/context';
import { AppShell } from './components/Shell';
import { EmptyState, ForbiddenState, Skeleton, Toasts } from './components/ui';
import { Link, navigate, useLocation } from './lib/router';
import { es } from './i18n/es';
import { Overview } from './features/overview/Overview';
import { OrdersPage } from './features/orders/OrdersPage';
import { OrderDetail } from './features/orders/OrderDetail';
import { ErrorsPage } from './features/errors/ErrorsPage';
import { AlertsPage } from './features/alerts/AlertsPage';
import { AuditPage, IntegrationsPage, PlatformPage, ReportsPage, SettingsPage, TeamPage } from './features/misc/Pages';

function Gate({ children }: { children: ReactNode }) {
  const { loading } = useSession();
  if (loading) return <div className="page"><Skeleton h={30} w={240} /><Skeleton h={200} /></div>;
  return <>{children}</>;
}

function SelectOrg() {
  const { memberships } = useSession();
  const usable = memberships.filter((m) => m.member_status === 'active');
  useEffect(() => { if (usable.length === 1 && usable[0]!.org_active) navigate(`/app/${usable[0]!.organization_id}/overview`, true); }, [usable]);
  return (
    <div className="page narrow">
      <h1>{es.org.select}</h1>
      <div className="stack">
        {usable.map((m) => (
          <Link key={m.organization_id} to={m.org_active ? `/app/${m.organization_id}/overview` : '/suspended'} className="card">
            <strong>{m.name}</strong> <span className="muted">{m.slug}</span>
          </Link>
        ))}
      </div>
      {usable.length === 0 && <EmptyState title={es.common.forbidden} text={es.common.forbiddenHelp} />}
    </div>
  );
}

function OrgRoutes({ rest }: { rest: string[] }) {
  const { org, role } = useOrg();
  if (org && !org.is_active) return <Suspended />;
  if (!role) return <ForbiddenState />;
  const [section = 'overview', id] = rest;
  switch (section) {
    case 'overview': return <Overview />;
    case 'orders': return id ? <OrderDetail orderId={id} key={id} /> : <OrdersPage />;
    case 'errors': return <ErrorsPage />;
    case 'alerts': return <AlertsPage />;
    case 'integrations': return <IntegrationsPage />;
    case 'reports': return <ReportsPage />;
    case 'audit': return <AuditPage />;
    case 'team': return <TeamPage />;
    case 'settings': return <SettingsPage />;
    default: return <NotFound />;
  }
}

function NotFound() {
  return <div className="page"><EmptyState title={es.common.notFound} action={<Link to="/" className="btn">{es.common.backToOverview}</Link>} /></div>;
}
function Suspended() {
  return <div className="page narrow"><EmptyState title={es.org.suspended} text={es.org.suspendedHelp} /></div>;
}

function Router() {
  const { path } = useLocation();
  const { session } = useSession();
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'app' && parts[1]) {
    const orgId = parts[1];
    const section = parts[2] ?? 'overview';
    return (
      <OrgProvider orgId={orgId} key={orgId}>
        <LiveProvider orgId={orgId}>
          <AppShell section={section} isPlatform={false}><OrgRoutes rest={parts.slice(2)} /></AppShell>
        </LiveProvider>
      </OrgProvider>
    );
  }
  if (parts[0] === 'platform') {
    return session?.is_platform_admin ? <div className="page"><PlatformPage /></div> : <div className="page"><ForbiddenState /></div>;
  }
  if (parts[0] === 'suspended') return <Suspended />;
  if (parts[0] === '403') return <div className="page"><ForbiddenState /></div>;
  if (parts.length === 0 || parts[0] === 'select-org') return <SelectOrg />;
  return <div className="page"><NotFound /></div>;
}

export function App() {
  return (
    <ClientProvider>
      <ToastProvider>
        <SessionProvider>
          <Gate><Router /></Gate>
          <Toasts />
        </SessionProvider>
      </ToastProvider>
    </ClientProvider>
  );
}
