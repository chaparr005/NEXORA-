import { test } from 'node:test';
import assert from 'node:assert/strict';
import { neutralizeCell, toCsv } from '../src/lib/csv';
import { formatDuration, formatRate, formatRelative, isValidTimeZone } from '../src/lib/format';
import { can, denialReason, requiresMfa } from '../src/lib/permissions';
import type { OrgRole } from '../src/data/types';

test('CSV injection: celdas que empiezan por = + - @ tab o CR se neutralizan', () => {
  for (const bad of ['=SUM(A1)', '+1', '-2', '@cmd', '\tx', '\rx']) {
    assert.equal(neutralizeCell(bad), `'${bad}`, JSON.stringify(bad));
  }
  assert.equal(neutralizeCell('normal'), 'normal');
  assert.equal(neutralizeCell(null), '');
  assert.equal(neutralizeCell(12), '12');
  assert.equal(neutralizeCell({ a: 1 }), '{"a":1}');
});

test('CSV: BOM, escape de comillas/comas/saltos y cabeceras también neutralizadas', () => {
  const csv = toCsv(
    [{ a: 'x,y', b: 'dice "hola"', c: '=HYPERLINK("http://x")' }, { a: 'línea\nnueva', b: '', c: null }],
    [{ key: 'a', header: 'A' }, { key: 'b', header: 'B' }, { key: 'c', header: '=bad' }],
  );
  assert.ok(csv.startsWith('﻿'));
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines[0], "A,B,'=bad");
  assert.equal(lines[1], `"x,y","dice ""hola""","'=HYPERLINK(""http://x"")"`);
  assert.ok(csv.includes('"línea\nnueva"'));
});

test('formato de duración', () => {
  assert.equal(formatDuration(null), '—');
  assert.equal(formatDuration(850), '850 ms');
  assert.equal(formatDuration(4200), '4,2 s');
  assert.equal(formatDuration(125_000), '2 min 5 s');
  assert.equal(formatDuration(120_000), '2 min');
  assert.equal(formatDuration(7_500_000), '2 h 5 min');
  assert.equal(formatDuration(90_000_000), '1 d 1 h');
  assert.equal(formatDuration(-5), '0 ms');
});

test('formato de tasas y fechas relativas', () => {
  assert.equal(formatRate(null), '—');
  assert.equal(formatRate(0.9234), '92,3 %');
  assert.equal(formatRate(0), '0,0 %');
  const now = Date.parse('2026-12-01T12:00:00Z');
  assert.equal(formatRelative('2026-12-01T11:55:00Z', now), 'hace 5 min');
  assert.equal(formatRelative('2026-12-01T12:07:00Z', now), 'en 7 min');
  assert.equal(formatRelative(null, now), '—');
});

test('zonas horarias válidas e inválidas', () => {
  assert.equal(isValidTimeZone('America/Bogota'), true);
  assert.equal(isValidTimeZone('Mars/Olympus'), false);
});

test('permisos: coincide con la matriz del documento (§8)', () => {
  const roles: OrgRole[] = ['admin', 'operator', 'auditor'];
  const expect: Record<string, [boolean, boolean, boolean]> = {
    view_orders: [true, true, true], view_errors: [true, true, true], view_alerts: [true, true, true],
    view_audit: [true, false, true], view_integrations: [true, true, false], view_team: [true, true, true],
    retry_failures: [true, true, false], resolve_failures: [true, true, false], handle_alerts: [true, true, false],
    manage_integrations: [true, false, false], manage_members: [true, false, false], manage_settings: [true, false, false],
    export_csv: [true, true, true], export_audit: [true, false, true],
  };
  for (const [cap, vals] of Object.entries(expect)) {
    roles.forEach((r, i) => assert.equal(can(r, cap as never), vals[i], `${r}:${cap}`));
  }
  assert.equal(can(null, 'view_orders'), false);
});

test('permisos: las acciones administrativas exigen MFA', () => {
  assert.equal(requiresMfa('manage_members'), true);
  assert.equal(requiresMfa('retry_failures'), false);
  assert.equal(denialReason('admin', 'manage_members', 'aal1'), 'mfa');
  assert.equal(denialReason('admin', 'manage_members', 'aal2'), null);
  assert.equal(denialReason('operator', 'manage_members', 'aal2'), 'role');
  assert.equal(denialReason('operator', 'retry_failures', 'aal1'), null);
});
