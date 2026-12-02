import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyDropiStatus, normalizeDropiOrder, signalFor, type DropiOrderRow } from '../src/integrations/dropi/mapping.ts';

// Datos INVENTADOS con la misma forma que devuelve Dropi. Nunca pegar datos reales de clientes aquí.
const row: DropiOrderRow = {
  order_id: '1000001', status: 'ENTREGADO', customer_name: 'Cliente Ejemplo', customer_phone: '3000000000', city: 'CIUDAD',
  total: 55000, currency: 'COP', payment_method: '', shipping_company: 'ENVIA', rate_type: 'CON RECAUDO',
  created_at: '2026-11-16T18:37:23', tracking_code: '000000000000',
};

test('clasifica estados conocidos y desconocidos', () => {
  assert.equal(classifyDropiStatus('ENTREGADO'), 'delivered');
  assert.equal(classifyDropiStatus('ERROR_GENERANDO_GUIA'), 'guide_error');
  assert.equal(classifyDropiStatus('ESTADO NUEVO'), 'unknown');
});
test('error de guía abre fallo; desconocido solo se conserva', () => {
  assert.equal(signalFor('guide_error'), 'open_failure');
  assert.equal(signalFor('unknown'), 'track_only');
  assert.equal(signalFor('delivered'), 'ingest');
});
test('el normalizado no contiene nombre ni teléfono', () => {
  const n = normalizeDropiOrder(row);
  const s = JSON.stringify(n);
  assert.ok(!s.includes('Cliente Ejemplo') && !s.includes('3000000000'));
  assert.equal(n.cash_on_delivery, true);
  assert.equal(n.external_id, '1000001');
});
test('rechaza order_id inválido', () => {
  assert.throws(() => normalizeDropiOrder({ ...row, order_id: 'abc' }));
});

// Con datos REALES de Dropi (solo lectura, sin datos personales). El archivo es local y no se sube a GitHub.
import { existsSync, readFileSync } from 'node:fs';
const realPath = new URL('../fixtures/dropi-real.local.json', import.meta.url);
test('pedidos reales de Dropi se normalizan', { skip: !existsSync(realPath) }, () => {
  const rows = JSON.parse(readFileSync(realPath, 'utf8')) as Omit<DropiOrderRow, 'customer_name' | 'customer_phone' | 'payment_method' | 'tracking_code'>[];
  assert.ok(rows.length > 0);
  for (const r of rows) {
    const n = normalizeDropiOrder({ ...r, customer_name: '', customer_phone: '', payment_method: '', tracking_code: '' });
    assert.equal(n.family, 'delivered');
    assert.equal(n.currency, 'COP');
    assert.equal(n.cash_on_delivery, true);
  }
});
