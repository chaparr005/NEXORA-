// Contrato ÚNICO entre la interfaz y los datos. Ninguna pantalla importa el mock ni Supabase.
// Los nombres siguen las funciones del esquema SQL v0.2 (docs/ARQUITECTURA_v0.2.md §7.2).

import type {
  Alert, AuditEvent, DashboardSummary, DuplicateAttempt, FailedAttempt, FailedOrder, FailedStatus,
  Integration, Member, Membership, Order, OrderFilters, OrderSource, Organization,
  RejectionReasonRow, Session, TimelineEntry, TimeseriesPoint,
} from './types';
import type { Bucket } from '../lib/metrics';

export interface Page<T> { rows: T[]; next: string | null; total: number }

export interface SummaryQuery {
  from: string; to: string; source?: string; integrationId?: string; includeTest?: boolean;
}

export interface NexoraClient {
  readonly kind: 'mock' | 'supabase';
  getSession(): Promise<Session>;
  getMyMemberships(): Promise<Membership[]>;
  getOrganization(orgId: string): Promise<Organization>;

  // lectura (siempre acotada a una empresa)
  listOrders(orgId: string, filters: OrderFilters, cursor?: string | null, limit?: number): Promise<Page<Order>>;
  getOrder(orgId: string, orderId: string): Promise<Order>;
  listDuplicates(orgId: string, orderId: string): Promise<DuplicateAttempt[]>;
  orderTimeline(orgId: string, orderId: string): Promise<TimelineEntry[]>;
  listFailedOrders(orgId: string, statuses?: FailedStatus[]): Promise<FailedOrder[]>;
  listAttempts(orgId: string, failedId: string): Promise<FailedAttempt[]>;
  listAlerts(orgId: string): Promise<Alert[]>;
  listIntegrations(orgId: string): Promise<Integration[]>;
  listSources(orgId: string): Promise<OrderSource[]>;
  listMembers(orgId: string): Promise<Member[]>;
  listAuditEvents(orgId: string, limit?: number): Promise<AuditEvent[]>;

  // métricas (equivalentes a las funciones SQL dashboard_summary, orders_timeseries, ...)
  dashboardSummary(orgId: string, q: SummaryQuery): Promise<DashboardSummary>;
  ordersTimeseries(orgId: string, q: SummaryQuery, bucket: Bucket): Promise<TimeseriesPoint[]>;
  rejectionsByReason(orgId: string, q: SummaryQuery): Promise<RejectionReasonRow[]>;

  // acciones (únicas escrituras permitidas; cada una es una función del servidor)
  requestRetry(orgId: string, failedId: string, note?: string): Promise<void>;
  requestRetryBulk(orgId: string, ids: string[], note?: string): Promise<{ requested: number; skipped: { id: string; reason: string }[] }>;
  resolveFailureManually(orgId: string, failedId: string, resolution: 'manually_processed' | 'discarded', note: string): Promise<void>;
  acknowledgeAlert(orgId: string, alertId: string, assignTo?: string): Promise<void>;
  resolveAlert(orgId: string, alertId: string, note?: string): Promise<void>;
  logExport(orgId: string, kind: 'orders' | 'errors' | 'alerts' | 'audit' | 'search' | 'report', filters: Record<string, unknown>, rowCount: number): Promise<void>;

  /** Suscripción a cambios (Realtime en Supabase; simulador en el mock). Devuelve la función para cancelar. */
  subscribe(orgId: string, onChange: () => void): () => void;
}
