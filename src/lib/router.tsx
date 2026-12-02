// Enrutador mínimo basado en hash (#/ruta?clave=valor). Sin dependencias y apto para
// GitHub Pages o cualquier subruta. El estado de los filtros vive en la URL (compartible).
import { createElement, useCallback, useEffect, useState, type MouseEvent, type ReactNode } from 'react';

export interface Location { path: string; params: URLSearchParams }

function read(): Location {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { path: path || '/', params: new URLSearchParams(qs ?? '') };
}

export function navigate(to: string, replace = false): void {
  const target = `#${to}`;
  if (replace) window.history.replaceState(null, '', target);
  else window.location.hash = to;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function useLocation(): Location {
  const [loc, setLoc] = useState<Location>(read);
  useEffect(() => {
    const on = () => setLoc(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return loc;
}

/** Lee/escribe un conjunto de parámetros en la URL conservando la ruta. */
export function useUrlParams<T extends Record<string, string>>(defaults: T): [T, (patch: Partial<T>) => void] {
  const loc = useLocation();
  const value = { ...defaults } as Record<string, string>;
  for (const k of Object.keys(defaults)) {
    const v = loc.params.get(k);
    if (v !== null) value[k] = v;
  }
  const set = useCallback((patch: Partial<T>) => {
    const next = new URLSearchParams(read().params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === '' || v === defaults[k]) next.delete(k);
      else next.set(k, String(v));
    }
    const qs = next.toString();
    navigate(`${read().path}${qs ? `?${qs}` : ''}`, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [value as T, set];
}

export function Link(props: { to: string; className?: string; children?: ReactNode; title?: string; 'aria-label'?: string }) {
  const { to, children, ...rest } = props;
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(to);
  };
  return createElement('a', { href: `#${to}`, onClick, ...rest }, children);
}
