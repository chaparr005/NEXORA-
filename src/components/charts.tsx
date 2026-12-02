// Gráficas SVG propias (sin dependencias). Siempre con alternativa accesible en tabla.
import type { TimeseriesPoint } from '../data/types';
import { formatInt } from '../lib/format';
import { es } from '../i18n/es';

const SERIES = [
  { key: 'received', label: 'Recibidos', cls: 'line-received' },
  { key: 'processed', label: 'Procesados', cls: 'line-processed' },
  { key: 'failed', label: 'Fallidos', cls: 'line-failed' },
] as const;

function niceMax(n: number): number {
  if (n <= 5) return 5;
  const p = 10 ** Math.floor(Math.log10(n));
  return Math.ceil(n / p) * p;
}

export function TimeSeriesChart({ points, hourly }: { points: TimeseriesPoint[]; hourly: boolean }) {
  if (points.length === 0) return <p className="muted">{es.common.noResults}</p>;
  const W = 720, H = 220, L = 38, R = 10, T = 10, B = 26;
  const max = niceMax(Math.max(...points.map((p) => p.received)));
  const x = (i: number) => L + (points.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (points.length - 1));
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const label = (b: string) => (hourly ? b.slice(11, 16) : b.slice(5));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));
  const step = Math.max(1, Math.ceil(points.length / 7));
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Evolución de pedidos recibidos, procesados y fallidos" preserveAspectRatio="none">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="grid" />
            <text x={L - 6} y={y(t) + 4} textAnchor="end" className="axis">{formatInt(t)}</text>
          </g>
        ))}
        {points.map((p, i) => i % step === 0 && (
          <text key={p.bucket} x={x(i)} y={H - 8} textAnchor="middle" className="axis">{label(p.bucket)}</text>
        ))}
        {SERIES.map((s) => (
          <polyline key={s.key} className={`line ${s.cls}`} fill="none"
            points={points.map((p, i) => `${x(i)},${y(p[s.key])}`).join(' ')} />
        ))}
        {points.map((p, i) => (
          <circle key={p.bucket} cx={x(i)} cy={y(p.received)} r={3} className="pt line-received-dot">
            <title>{`${p.bucket}: ${p.received} recibidos · ${p.processed} procesados · ${p.failed} fallidos`}</title>
          </circle>
        ))}
      </svg>
      <figcaption className="legend">
        {SERIES.map((s) => <span key={s.key}><i className={`swatch ${s.cls}`} aria-hidden="true" />{s.label}</span>)}
      </figcaption>
      <details className="chart-data">
        <summary>Ver datos de la gráfica</summary>
        <div className="table-wrap">
          <table className="table"><thead><tr><th>Periodo</th><th>Recibidos</th><th>Procesados</th><th>Rechazados</th><th>Fallidos</th></tr></thead>
            <tbody>{points.map((p) => (
              <tr key={p.bucket}><td className="mono">{p.bucket}</td><td>{p.received}</td><td>{p.processed}</td><td>{p.rejected}</td><td>{p.failed}</td></tr>
            ))}</tbody></table>
        </div>
      </details>
    </figure>
  );
}

export interface BarItem { label: string; value: number; tone: string; hint?: string }

/** Barras horizontales que parten de 0; cada barra muestra su valor. */
export function BarList({ items, total }: { items: BarItem[]; total?: number }) {
  const max = Math.max(1, total ?? Math.max(...items.map((i) => i.value)));
  return (
    <ul className="bars">
      {items.map((it) => (
        <li key={it.label} title={it.hint}>
          <span className="bar-label">{it.label}</span>
          <span className="bar-track"><span className={`bar-fill tone-${it.tone}`} style={{ width: `${(it.value / max) * 100}%` }} /></span>
          <span className="bar-value">{formatInt(it.value)}</span>
        </li>
      ))}
    </ul>
  );
}
