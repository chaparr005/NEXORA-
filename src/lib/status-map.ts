// ÚNICO mapa de estados → tono visual. Todo badge de la app sale de aquí.
import type {
  AlertSeverity, AuditEventType, FailedStatus, HealthStatus, OrderStatus,
} from '../data/types';

/** Tonos semánticos = clases CSS `.tone-*` (tokens en styles/tokens.css). */
export type Tone = 'sky' | 'indigo' | 'violet' | 'emerald' | 'amber' | 'orange' | 'red' | 'slate' | 'redsolid';

export const orderTone: Record<OrderStatus, Tone> = {
  received: 'sky', validated: 'indigo', processing: 'violet', processed: 'emerald',
  rejected: 'amber', failed: 'red', discarded: 'slate',
};

export const failedTone: Record<FailedStatus, Tone> = {
  pending: 'amber', retry_requested: 'orange', retrying: 'violet', resolved: 'emerald', abandoned: 'red',
};

export const severityTone: Record<AlertSeverity, Tone> = {
  low: 'slate', medium: 'amber', high: 'orange', critical: 'redsolid',
};

export const healthTone: Record<HealthStatus, Tone> = {
  healthy: 'emerald', degraded: 'amber', down: 'red', unknown: 'slate', inactive: 'slate',
};

export type EventFamily =
  | 'reception' | 'process' | 'success' | 'warning' | 'error' | 'retry' | 'admin';

export const familyTone: Record<EventFamily, Tone> = {
  reception: 'sky', process: 'violet', success: 'emerald', warning: 'amber',
  error: 'red', retry: 'orange', admin: 'slate',
};

const FAMILY: Partial<Record<AuditEventType, EventFamily>> = {
  ORDER_RECEIVED: 'reception', ORDER_VALIDATED: 'process', ORDER_PROCESSING: 'process',
  ORDER_PROCESSED: 'success', RETRY_SUCCEEDED: 'success', ORDER_REJECTED: 'warning',
  DUPLICATE_DETECTED: 'warning', ERROR: 'error', RETRY_EXHAUSTED: 'error',
  RETRY_REQUESTED: 'retry', RETRY_STARTED: 'retry',
};

export function eventFamily(e: AuditEventType): EventFamily {
  return FAMILY[e] ?? 'admin';
}

/** Orden de severidad para ordenar alertas. */
export const severityRank: Record<AlertSeverity, number> = { low: 0, medium: 1, high: 2, critical: 3 };
