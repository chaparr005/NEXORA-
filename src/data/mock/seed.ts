// Datos de demostración FICTICIOS, deterministas (semilla fija) y generados con el propio Engine,
// de modo que pedidos, intentos y auditoría son coherentes por construcción.

import { Engine, MAX_RETRIES_DEFAULT, type Db } from './engine';
import type { Alert, Integration, Member, OrderSource, Organization } from '../types';

export const ORG_MAIN = 'org_demo';
export const ORG_OTHER = 'org_otra';
export const DEMO_USER = { userId: 'u_demo', email: 'demo@nexora.test' };

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CITIES = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Bucaramanga', 'Cartagena'];
const NAMES = ['Cliente Ficticio A', 'Cliente Ficticio B', 'Cliente Ficticio C', 'Cliente Ficticio D'];
const SKUS = ['SKU-001', 'SKU-014', 'SKU-027', 'SKU-033', 'SKU-102'];
const REJECTIONS: [string, string][] = [
  ['ADDRESS_INVALID', 'La dirección de entrega es inválida o está incompleta'],
  ['ITEMS_EMPTY', 'El pedido no contiene ítems'],
  ['TOTAL_MISMATCH', 'El total no coincide con la suma de los ítems'],
  ['CUSTOMER_MISSING', 'Faltan los datos del cliente'],
  ['SKU_UNKNOWN', 'Contiene un SKU que no existe en el catálogo'],
];
const FAIL_ERRORS: { stage: string; cls: 'transient' | 'permanent'; code: string; msg: string }[] = [
  { stage: 'processing', cls: 'transient', code: 'ERP_TIMEOUT', msg: 'Tiempo de espera agotado al contactar el ERP' },
  { stage: 'processing', cls: 'transient', code: 'HTTP_503', msg: 'El servicio de inventario respondió 503' },
  { stage: 'validation', cls: 'transient', code: 'CATALOG_UNAVAILABLE', msg: 'Catálogo no disponible temporalmente' },
  { stage: 'processing', cls: 'permanent', code: 'ORDER_LOCKED', msg: 'El pedido está bloqueado en el sistema destino' },
];

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

function payloadFor(i: number, rng: () => number, ext: string) {
  const n = 1 + Math.floor(rng() * 3);
  const items = Array.from({ length: n }, () => ({
    sku: SKUS[Math.floor(rng() * SKUS.length)] as string,
    qty: 1 + Math.floor(rng() * 3),
    price: 15000 + Math.floor(rng() * 12) * 5000,
  }));
  return {
    order_ref: ext,
    customer: { name: NAMES[i % NAMES.length], city: CITIES[Math.floor(rng() * CITIES.length)] },
    items,
    total: items.reduce((a, it) => a + it.qty * it.price, 0),
    currency: 'COP',
  };
}

const OK_VALIDATION = {
  passed: true,
  checks: [
    { rule: 'items_presentes', passed: true },
    { rule: 'total_coherente', passed: true },
    { rule: 'direccion_valida', passed: true },
  ],
};

function buildStatic(): Db {
  const orgs: Organization[] = [
    { id: ORG_MAIN, name: 'Nexora Demo', slug: 'nexora-demo', is_test: true, is_active: true, timezone: 'America/Bogota' },
    { id: ORG_OTHER, name: 'Otra Empresa Demo', slug: 'otra-empresa-demo', is_test: true, is_active: true, timezone: 'America/Bogota' },
  ];
  const created = '2026-10-01T12:00:00.000Z';
  const mk = (id: string, name: string, provider: string, o: Partial<Integration>): Integration => ({
    id, organization_id: ORG_MAIN, provider, name, config: { region: 'co' }, has_secret: true,
    is_active: true, expected_interval_minutes: 120, health_status: 'healthy', last_activity_at: null,
    last_received_at: null, last_error_at: null, last_error_message: null, consecutive_errors: 0,
    created_at: created, ...o,
  });
  const integrations: Integration[] = [
    mk('int_shop', 'Tienda Shopify Centro', 'shopify', {}),
    mk('int_market', 'Marketplace API', 'marketplace', {
      health_status: 'degraded', consecutive_errors: 2, last_error_at: '2026-12-01T10:00:00.000Z',
      last_error_message: 'Respuesta 429 del proveedor (límite de tasa)',
    }),
    mk('int_woo', 'WooCommerce Norte', 'woocommerce', {
      is_active: false, health_status: 'inactive', expected_interval_minutes: null, has_secret: false,
    }),
    mk('int_courier', 'Courier API', 'courier_api', {
      health_status: 'down', consecutive_errors: 5, expected_interval_minutes: null,
      last_error_at: '2026-12-01T09:30:00.000Z', last_error_message: 'Conexión rechazada (ECONNREFUSED)',
    }),
    { ...mk('int_otra', 'Tienda Otra', 'shopify', {}), organization_id: ORG_OTHER },
  ];
  const src = (id: string, key: string, name: string, integ: string | null, org = ORG_MAIN): OrderSource => ({
    id, organization_id: org, integration_id: integ, source_key: key, name, is_active: true,
  });
  const sources: OrderSource[] = [
    src('src_shop', 'FICT-SHOP', 'Tienda online ficticia', 'int_shop'),
    src('src_market', 'FICT-MARKET', 'Marketplace ficticio', 'int_market'),
    src('src_b2b', 'FICT-B2B', 'Canal B2B ficticio', 'int_market'),
    src('src_otra', 'FICT-OTRA', 'Fuente de otra empresa', 'int_otra', ORG_OTHER),
  ];
  const member = (id: string, email: string, name: string, role: Member['role'], status: Member['status'], org = ORG_MAIN, exp: string | null = null): Member => ({
    organization_id: org, user_id: id, email, full_name: name, role, status,
    invitation_expires_at: exp, created_at: created,
  });
  const members: Member[] = [
    member('u_demo', 'demo@nexora.test', 'Usuario Demo', 'admin', 'active'),
    member('u_op', 'operador@nexora.test', 'Olga Operadora', 'operator', 'active'),
    member('u_aud', 'auditor@nexora.test', 'Andrés Auditor', 'auditor', 'active'),
    member('u_inv', 'invitada@nexora.test', 'Invitada Vencida', 'operator', 'invited', ORG_MAIN, '2026-11-20T00:00:00.000Z'),
    member('u_demo', 'demo@nexora.test', 'Usuario Demo', 'operator', 'active', ORG_OTHER),
  ];
  return { orgs, members, integrations, sources, orders: [], dups: [], failed: [], attempts: [], alerts: [], audit: [] };
}

/**
 * Genera la base de demostración. `now` es el instante "actual" de la simulación.
 * Con el mismo `seed` y `now` el resultado es idéntico (reproducible).
 */
export function buildDemoDb(now: number, seed = 42, runtimeClock?: () => number): Engine {
  const rng = mulberry32(seed);
  let t = now - 30 * DAY;
  const db = buildStatic();
  const eng = new Engine(db, () => t, rng);
  const run = (n: number) => `run_${n.toString(36).padStart(6, '0')}`;
  let runN = 1;

  const TOTAL = 400;
  const offsets = Array.from({ length: TOTAL }, (_, i) => {
    // más densidad en los días recientes
    const u = rng();
    return now - Math.floor(u * u * 30 * DAY) - (i % 7) * 1000;
  }).sort((a, b) => a - b);

  const sources = ['FICT-SHOP', 'FICT-SHOP', 'FICT-SHOP', 'FICT-MARKET', 'FICT-MARKET', 'FICT-B2B'];
  const recent = (ts: number) => now - ts < 6 * HOUR;
  const ids: { id: string; ts: number; source: string; ext: string }[] = [];
  let failKind = 0;

  offsets.forEach((ts, i) => {
    const source = sources[Math.floor(rng() * sources.length)] as string;
    const ext = `${source.slice(5, 6)}${source === 'FICT-B2B' ? 'B' : ''}-${(10000 + i).toString()}`;
    t = ts;
    const payload = payloadFor(i, rng, ext);
    const r = run(runN++);
    const { order_id } = eng.ingestOrder(ORG_MAIN, source, ext, payload, r);
    ids.push({ id: order_id, ts, source, ext });
    const roll = rng();
    const step = (min: number, max: number) => { t += Math.floor(min + rng() * (max - min)); };

    if (recent(ts) && roll < 0.35) {
      // pedidos recientes en curso (algunos "estancados" si son de hace > 1 h)
      if (roll < 0.12) return; // se queda en received
      step(1000, 4000); eng.setOrderStatus(ORG_MAIN, order_id, 'validated', r, { validationResult: OK_VALIDATION, normalized: { total: payload.total } });
      if (roll < 0.24) return;
      step(1000, 4000); eng.setOrderStatus(ORG_MAIN, order_id, 'processing', r);
      return;
    }

    if (roll < 0.80 || (roll >= 0.93 && roll < 0.96)) {
      step(1000, 5000); eng.setOrderStatus(ORG_MAIN, order_id, 'validated', r, { validationResult: OK_VALIDATION, normalized: { total: payload.total, currency: 'COP' } });
      step(1000, 8000); eng.setOrderStatus(ORG_MAIN, order_id, 'processing', r);
      step(2000, rng() < 0.08 ? 4 * MIN : 60_000); eng.setOrderStatus(ORG_MAIN, order_id, 'processed', r);
      return;
    }
    if (roll < 0.88) {
      const [code, reason] = REJECTIONS[Math.floor(rng() * REJECTIONS.length)] as [string, string];
      step(1000, 3000);
      eng.setOrderStatus(ORG_MAIN, order_id, 'rejected', r, {
        rejectionCode: code, reason,
        validationResult: { passed: false, checks: [
          { rule: 'items_presentes', passed: code !== 'ITEMS_EMPTY' },
          { rule: 'total_coherente', passed: code !== 'TOTAL_MISMATCH' },
          { rule: 'direccion_valida', passed: code !== 'ADDRESS_INVALID', message: code === 'ADDRESS_INVALID' ? reason : undefined },
        ] },
      });
      return;
    }
    if (roll < 0.93 || roll >= 0.96) {
      // fallos en distintos estados del ciclo de vida
      // El ciclo de vida depende de la antigüedad, para no generar eventos en el futuro:
      //  < 2 h: pendiente de reintento · 2 h–3 d: éxito/manual/permanente · > 3 d: también agotado/descartado.
      const age = now - ts;
      const pool = age < 2 * HOUR ? [0] : age < 3 * DAY ? [1, 3, 5] : [1, 2, 3, 4, 5];
      const kind = pool[failKind++ % pool.length] as number;
      const err = (FAIL_ERRORS[kind === 5 ? 3 : kind % 3] as typeof FAIL_ERRORS[number]);
      step(1000, 4000); eng.setOrderStatus(ORG_MAIN, order_id, 'validated', r, { validationResult: OK_VALIDATION });
      if (err.stage === 'processing') { step(1000, 4000); eng.setOrderStatus(ORG_MAIN, order_id, 'processing', r); }
      step(1000, 5000);
      eng.recordFailure(ORG_MAIN, order_id, err.stage, err.cls, err.code, err.msg, r);
      if (kind === 0 || kind === 5) return; // pendiente reciente / permanente (abandoned)
      if (kind === 1) { // reintento completado con éxito
        t += 6 * MIN; eng.claimRetries('retry_worker', 50);
        step(1000, 3000);
        if (err.stage === 'processing') { eng.setOrderStatus(ORG_MAIN, order_id, 'processing', run(runN++)); }
        else { eng.setOrderStatus(ORG_MAIN, order_id, 'validated', run(runN++)); eng.setOrderStatus(ORG_MAIN, order_id, 'processing', run(runN++)); }
        step(2000, 9000); eng.setOrderStatus(ORG_MAIN, order_id, 'processed', run(runN++));
        return;
      }
      if (kind === 2) { // reintentos agotados (abandoned por max_retries)
        for (let k = 0; k < MAX_RETRIES_DEFAULT; k++) { // 1 intento inicial + 5 reintentos
          t += 7 * HOUR; eng.claimRetries('retry_worker', 50);
          t += 2000; eng.recordFailure(ORG_MAIN, order_id, err.stage, err.cls, err.code, err.msg, run(runN++));
        }
        return;
      }
      if (kind === 3) { // resuelto manualmente
        t += HOUR; eng.resolveFailureManually(eng.db.failed.find((f) => f.order_id === order_id)!.id, 'manually_processed', 'Procesado a mano tras confirmar con el cliente', DEMO_USER);
        return;
      }
      if (kind === 4) { // descartado
        t += HOUR; eng.resolveFailureManually(eng.db.failed.find((f) => f.order_id === order_id)!.id, 'discarded', 'Pedido duplicado por el cliente en otra tienda', DEMO_USER);
        return;
      }
    }
  });

  // Un caso con reintento EN CURSO (retrying), reciente y con lease vigente.
  {
    t = now - 14 * MIN;
    const ext = 'FS-RETRY-1';
    const r = run(runN++);
    const { order_id } = eng.ingestOrder(ORG_MAIN, 'FICT-SHOP', ext, payloadFor(9, rng, ext), r);
    t += 2000; eng.setOrderStatus(ORG_MAIN, order_id, 'validated', r, { validationResult: OK_VALIDATION });
    t += 2000; eng.setOrderStatus(ORG_MAIN, order_id, 'processing', r);
    t += 2000; eng.recordFailure(ORG_MAIN, order_id, 'processing', 'transient', 'ERP_TIMEOUT', 'Tiempo de espera agotado al contactar el ERP', r);
    t = now - 4 * MIN; eng.claimRetries('retry_worker', 50);
  }

  // Un caso pendiente reciente: su próximo reintento automático aún está en el futuro.
  {
    t = now - 6 * MIN;
    const ext = 'FS-PENDING-1';
    const r = run(runN++);
    const { order_id } = eng.ingestOrder(ORG_MAIN, 'FICT-MARKET', ext, payloadFor(11, rng, ext), r);
    t += 1500; eng.setOrderStatus(ORG_MAIN, order_id, 'validated', r, { validationResult: OK_VALIDATION });
    t += 1500; eng.setOrderStatus(ORG_MAIN, order_id, 'processing', r);
    t += 1500; eng.recordFailure(ORG_MAIN, order_id, 'processing', 'transient', 'HTTP_503', 'El servicio de inventario respondió 503', r);
  }

  // Duplicados exactos y 3 con contenido distinto (sobre pedidos ya existentes)
  const picks = [...ids].sort(() => rng() - 0.5).slice(0, 33);
  picks.forEach((p, idx) => {
    t = Math.min(now - 1000, p.ts + 30_000 + Math.floor(rng() * 20 * MIN));
    const original = db.orders.find((o) => o.id === p.id)!;
    const conflicting = idx < 3;
    const payload = conflicting ? { ...original.payload, total: Number(original.payload.total) + 1000 } : original.payload;
    eng.ingestOrder(ORG_MAIN, p.source, p.ext, payload, run(runN++));
  });

  // Algunos pedidos en la otra empresa (para probar aislamiento)
  for (let i = 0; i < 18; i++) {
    t = now - Math.floor(rng() * 10 * DAY);
    const ext = `OT-${5000 + i}`;
    const { order_id } = eng.ingestOrder(ORG_OTHER, 'FICT-OTRA', ext, payloadFor(i, rng, ext), run(runN++));
    t += 2000; eng.setOrderStatus(ORG_OTHER, order_id, 'validated', run(runN++));
    t += 2000; eng.setOrderStatus(ORG_OTHER, order_id, 'processing', run(runN++));
    t += 4000; eng.setOrderStatus(ORG_OTHER, order_id, 'processed', run(runN++));
  }

  // Actividad de las integraciones (derivada de los pedidos reales)
  for (const integ of db.integrations.filter((i) => i.organization_id === ORG_MAIN)) {
    const srcKeys = db.sources.filter((s) => s.integration_id === integ.id).map((s) => s.source_key);
    const last = db.orders.filter((o) => srcKeys.includes(o.source)).map((o) => o.received_at).sort().pop() ?? null;
    if (last) { integ.last_received_at = last; integ.last_activity_at = last; }
  }

  t = now;
  seedAlerts(eng, now);
  eng.clock = runtimeClock ?? (() => now);
  return eng;
}

function seedAlerts(eng: Engine, now: number): void {
  const db = eng.db;
  const iso = (ms: number) => new Date(ms).toISOString();
  const abandoned = db.failed.find((f) => f.status === 'abandoned' && f.abandoned_reason === 'max_retries');
  const conflict = db.orders.find((o) => o.has_conflicting_duplicate);
  const stuck = db.orders.find((o) => o.status === 'received' && now - Date.parse(o.status_changed_at) > HOUR);
  const base = (id: string, type: Alert['alert_type'], sev: Alert['severity'], status: Alert['status'], title: string, desc: string, o: Partial<Alert>): Alert => ({
    id, organization_id: ORG_MAIN, alert_type: type, severity: sev, status, title, description: desc,
    entity_type: null, entity_id: null, occurrence_count: 1, suppressed_count: 0, suggested_action: null,
    details: {}, first_seen_at: iso(now - 3 * HOUR), last_seen_at: iso(now - 10 * MIN), assigned_to: null,
    acknowledged_by: null, acknowledged_at: null, resolved_by: null, resolved_at: null,
    resolution_note: null, ...o,
  });
  db.alerts.push(
    base('alr_1', 'connection_problem', 'critical', 'open', 'Problema de conexión: Courier API', 'Estado down con 5 errores consecutivos.', {
      entity_type: 'integration', entity_id: 'int_courier', occurrence_count: 14,
      suggested_action: 'Revise credenciales y disponibilidad del proveedor; rote la credencial si expiró.',
    }),
    base('alr_2', 'connection_problem', 'high', 'acknowledged', 'Problema de conexión: Marketplace API', 'Estado degraded con 2 errores consecutivos.', {
      entity_type: 'integration', entity_id: 'int_market', occurrence_count: 6, assigned_to: 'u_op',
      acknowledged_by: 'u_op', acknowledged_at: iso(now - 40 * MIN),
      suggested_action: 'El proveedor limita la tasa de peticiones: espaciar las consultas.',
    }),
    base('alr_3', 'retries_exhausted', 'high', 'open', 'Reintentos agotados', `${db.failed.filter((f) => f.status === 'abandoned' && f.abandoned_reason === 'max_retries').length} pedidos agotaron sus reintentos y requieren intervención manual.`, {
      suggested_action: 'Revise cada caso en el Centro de errores: reintente manualmente o resuélvalo con una nota.',
      details: { sample_order_id: abandoned?.order_id ?? null },
    }),
    base('alr_4', 'duplicate_conflict', 'medium', 'open', `Duplicado con contenido distinto: ${conflict?.external_id ?? '—'}`, 'El pedido volvió a llegar con contenido diferente.', {
      entity_type: 'order', entity_id: conflict?.id ?? null,
      suggested_action: 'Compare ambos contenidos en el detalle del pedido y confirme con la tienda de origen.',
    }),
    base('alr_5', 'order_stuck', 'high', 'open', 'Pedidos estancados', 'Hay pedidos que llevan más de 60 minutos sin avanzar de estado.', {
      occurrence_count: 3, details: { sample_order_id: stuck?.id ?? null },
      suggested_action: 'Abra el listado de pedidos filtrado por estados pendientes ordenado por antigüedad.',
    }),
    base('alr_6', 'error_accumulation', 'high', 'auto_resolved', 'Acumulación de errores', '12 intentos fallidos en la última hora.', {
      first_seen_at: iso(now - 2 * DAY), last_seen_at: iso(now - 2 * DAY + HOUR), resolved_at: iso(now - 2 * DAY + 2 * HOUR), occurrence_count: 9, suppressed_count: 2,
    }),
    base('alr_7', 'repeated_error', 'medium', 'resolved', 'Error repetitivo en processing (ERP_TIMEOUT)', '7 fallos con el mismo código en 60 minutos.', {
      first_seen_at: iso(now - 4 * DAY), last_seen_at: iso(now - 4 * DAY + HOUR), acknowledged_by: 'u_op', acknowledged_at: iso(now - 4 * DAY + 10 * MIN),
      resolved_by: 'u_demo', resolved_at: iso(now - 4 * DAY + 3 * HOUR), occurrence_count: 5, resolution_note: 'El ERP estuvo en mantenimiento; ya está estable.',
      entity_type: 'error_signature', entity_id: 'processing:ERP_TIMEOUT',
    }),
    base('alr_8', 'integration_inactive', 'medium', 'open', 'Integración inactiva: Tienda Shopify Centro', 'Sin pedidos recibidos dentro del intervalo esperado.', {
      entity_type: 'integration', entity_id: 'int_shop', assigned_to: null,
      suggested_action: 'Verifique la conexión con la plataforma de origen y el workflow de n8n.',
    }),
  );
}
