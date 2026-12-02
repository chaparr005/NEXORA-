// Exportación CSV segura. Neutraliza "CSV injection": una celda que empieza por
// = + - @ tab o retorno se interpreta como fórmula en Excel/Sheets.

const FORMULA_START = /^[=+\-@\t\r]/;

export function neutralizeCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const raw = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return FORMULA_START.test(raw) ? `'${raw}` : raw;
}

function escapeCell(text: string): string {
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv<T extends Record<string, unknown>>(
  rows: readonly T[], columns: readonly { key: keyof T & string; header: string }[],
): string {
  const head = columns.map((c) => escapeCell(neutralizeCell(c.header))).join(',');
  const body = rows.map((r) => columns.map((c) => escapeCell(neutralizeCell(r[c.key]))).join(','));
  // BOM para que Excel lea UTF-8 correctamente.
  return '﻿' + [head, ...body].join('\r\n');
}

/** Límite de filas exportables en el cliente (docs §9.6). */
export const CLIENT_EXPORT_MAX_ROWS = 50_000;
