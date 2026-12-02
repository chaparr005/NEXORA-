import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import type { NexoraClient } from '../data/client';
import { MockClient } from '../data/mock/mock-client';
import type { Membership, Organization, OrgRole, Session } from '../data/types';
import { can as canRole, denialReason, type Capability } from '../lib/permissions';

// ---------- cliente de datos ----------
interface ClientCtx { client: NexoraClient; version: number }
const ClientContext = createContext<ClientCtx | null>(null);

export function ClientProvider({ children }: { children: ReactNode }) {
  // Con las variables VITE_SUPABASE_* vacías (o el cliente real aún sin conectar) se usa el mock.
  const client = useMemo<NexoraClient>(() => new MockClient(), []);
  const [version, setVersion] = useState(0);
  useEffect(() => client.subscribe('', () => setVersion((v) => v + 1)), [client]);
  const value = useMemo(() => ({ client, version }), [client, version]);
  return <ClientContext.Provider value={value}>{children}</ClientContext.Provider>;
}

export function useClient(): NexoraClient {
  const c = useContext(ClientContext);
  if (!c) throw new Error('ClientProvider ausente');
  return c.client;
}
export function useClientVersion(): number {
  return useContext(ClientContext)?.version ?? 0;
}

// ---------- consultas (sin caché global: al cambiar de empresa los componentes se remontan) ----------
export interface QueryState<T> {
  data: T | undefined; error: Error | null; loading: boolean; refetch: () => void;
}

export function useQuery<T>(fn: () => Promise<T>, deps: readonly unknown[]): QueryState<T> {
  const [state, setState] = useState<{ data: T | undefined; error: Error | null; loading: boolean }>({
    data: undefined, error: null, loading: true,
  });
  const [nonce, setNonce] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fnRef.current().then(
      (data) => { if (alive) setState({ data, error: null, loading: false }); },
      (e: unknown) => { if (alive) setState((s) => ({ data: s.data, error: e instanceof Error ? e : new Error(String(e)), loading: false })); },
    );
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);
  const refetch = useCallback(() => setNonce((n) => n + 1), []);
  return { ...state, refetch };
}

// ---------- sesión y empresas ----------
interface SessionCtx { session: Session | null; memberships: Membership[]; loading: boolean }
const SessionContext = createContext<SessionCtx>({ session: null, memberships: [], loading: true });

export function SessionProvider({ children }: { children: ReactNode }) {
  const client = useClient();
  const version = useClientVersion();
  const q = useQuery(async () => ({ s: await client.getSession(), m: await client.getMyMemberships() }), [client, version]);
  const value = useMemo(
    () => ({ session: q.data?.s ?? null, memberships: q.data?.m ?? [], loading: q.loading && !q.data }),
    [q.data, q.loading],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
export function useSession(): SessionCtx { return useContext(SessionContext); }

// ---------- empresa activa ----------
interface OrgCtx {
  orgId: string; org: Organization | null; role: OrgRole | null; aal: 'aal1' | 'aal2';
  can: (cap: Capability) => boolean; why: (cap: Capability) => 'role' | 'mfa' | null; tz: string;
}
const OrgContext = createContext<OrgCtx | null>(null);

export function OrgProvider({ orgId, children }: { orgId: string; children: ReactNode }) {
  const client = useClient();
  const { session, memberships } = useSession();
  const orgQ = useQuery(() => client.getOrganization(orgId).catch(() => null), [client, orgId]);
  const role = memberships.find((m) => m.organization_id === orgId)?.role ?? null;
  const aal = session?.aal ?? 'aal1';
  const value = useMemo<OrgCtx>(() => ({
    orgId, org: orgQ.data ?? null, role, aal, tz: orgQ.data?.timezone ?? 'UTC',
    can: (cap) => canRole(role, cap),
    why: (cap) => denialReason(role, cap, aal),
  }), [orgId, orgQ.data, role, aal]);
  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}
export function useOrg(): OrgCtx {
  const o = useContext(OrgContext);
  if (!o) throw new Error('OrgProvider ausente');
  return o;
}

// ---------- tiempo real (debounce de 2 s; la UI re-consulta, no recalcula) ----------
interface LiveCtx { tick: number; lastUpdated: number; mode: 'realtime' | 'polling' | 'paused' }
const LiveContext = createContext<LiveCtx>({ tick: 0, lastUpdated: Date.now(), mode: 'realtime' });

export function LiveProvider({ orgId, children }: { orgId: string; children: ReactNode }) {
  const client = useClient();
  const [state, setState] = useState({ tick: 0, lastUpdated: Date.now() });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = client.subscribe(orgId, () => {
      if (timer) return;
      timer = setTimeout(() => { timer = null; setState((s) => ({ tick: s.tick + 1, lastUpdated: Date.now() })); }, 2000);
    });
    return () => { unsub(); if (timer) clearTimeout(timer); };
  }, [client, orgId]);
  const value = useMemo<LiveCtx>(() => ({ ...state, mode: 'realtime' }), [state]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}
export function useLive(): LiveCtx { return useContext(LiveContext); }

// ---------- avisos (toasts) ----------
export interface ToastItem { id: number; kind: 'ok' | 'error' | 'info'; text: string }
interface ToastCtx { push: (kind: ToastItem['kind'], text: string) => void; items: ToastItem[]; dismiss: (id: number) => void }
const ToastContext = createContext<ToastCtx>({ push: () => undefined, items: [], dismiss: () => undefined });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const push = useCallback((kind: ToastItem['kind'], text: string) => {
    const id = ++idRef.current;
    setItems((l) => [...l, { id, kind, text }]);
    setTimeout(() => dismiss(id), 5000);
  }, [dismiss]);
  const value = useMemo(() => ({ push, items, dismiss }), [push, items, dismiss]);
  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}
export function useToast(): ToastCtx { return useContext(ToastContext); }

// ---------- tema ----------
export type Theme = 'light' | 'dark';
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem('nexora.theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch { /* almacenamiento no disponible */ }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('nexora.theme', theme); } catch { /* ignorar */ }
  }, [theme]);
  return [theme, () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))];
}
