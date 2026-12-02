// Traducción PROPUESTA de datos de Dropi al modelo NEXORA. Funciones puras: no llaman a Dropi ni crean nada.
// Fuente de los campos: respuesta real de list_orders (solo lectura) observada el 2026-12-02.
// PENDIENTE de validar con el workflow real de n8n y con datos de más estados.

export interface DropiOrderRow {
  order_id: string; status: string; customer_name: string; customer_phone: string; city: string;
  total: number; currency: string; payment_method: string; shipping_company: string;
  rate_type: string; created_at: string; tracking_code: string;
}

/** Familias de estado logístico de Dropi (estados genéricos, sin transportadora). */
export type DropiFamily = 'pending' | 'guide_error' | 'in_transit' | 'delivered' | 'closed_negative' | 'return' | 'incident' | 'unknown';

const GENERIC: Record<string, DropiFamily> = {
  'PENDIENTE CONFIRMACION': 'pending', PENDIENTE: 'pending', GENERANDO_GUIA: 'pending',
  ERROR_GENERANDO_GUIA: 'guide_error',
  GUIA_GENERADA: 'in_transit', 'PREPARADO PARA TRANSPORTADORA': 'in_transit', 'ENTREGADO A TRANSPORTADORA': 'in_transit',
  'EN BODEGA DROPI': 'in_transit', 'RECOGIDO POR DROPI': 'in_transit', 'RECIBIDO POR DROPI': 'in_transit',
  ENTREGADO: 'delivered', 'PROCESO FINALIZADO': 'delivered',
  CANCELADO: 'closed_negative', RECHAZADO: 'closed_negative', GUIA_ANULADA: 'closed_negative', 'FINALIZADO POR RETENCION': 'closed_negative',
  DEVOLUCION: 'return', 'DEVOLUCION EN TRANSITO': 'return',
  'NOVEDAD SOLUCIONADA': 'incident', 'INDEMNIZADA POR DROPI': 'incident',
};

export function classifyDropiStatus(status: string): DropiFamily {
  return GENERIC[status.trim().toUpperCase()] ?? 'unknown';
}

/** Qué debe hacer NEXORA con cada familia (propuesta). */
export type NexoraSignal = 'ingest' | 'open_failure' | 'track_only';
export function signalFor(family: DropiFamily): NexoraSignal {
  if (family === 'guide_error') return 'open_failure'; // requiere acción humana o reintento controlado
  if (family === 'unknown') return 'track_only';       // nunca inventar un estado: se conserva tal cual
  return 'ingest';
}

export interface NormalizedDropiOrder {
  source: 'dropi'; external_id: string; family: DropiFamily; dropi_status: string;
  total: number; currency: string; city: string; carrier: string; cash_on_delivery: boolean;
  tracking_code: string | null; created_at: string;
  customer: { name_present: boolean; phone_present: boolean };
}

/** El normalizado NO guarda nombre ni teléfono (minimización de datos): solo si existen. El original vive en `payload`. */
export function normalizeDropiOrder(r: DropiOrderRow): NormalizedDropiOrder {
  if (!r.order_id || !/^\d+$/.test(r.order_id)) throw new Error('order_id de Dropi inválido');
  return {
    source: 'dropi', external_id: r.order_id, family: classifyDropiStatus(r.status), dropi_status: r.status,
    total: r.total, currency: r.currency, city: r.city, carrier: r.shipping_company,
    cash_on_delivery: r.rate_type.toUpperCase().includes('CON RECAUDO'),
    tracking_code: r.tracking_code || null, created_at: r.created_at,
    customer: { name_present: !!r.customer_name, phone_present: !!r.customer_phone },
  };
}
