import type { OrgRole } from '../data/types';

// ÚNICA fuente de la matriz de permisos de la UI (docs/ARQUITECTURA_v0.2.md §8).
// La seguridad real vive en el servidor (RLS + funciones); esto solo guía la interfaz.

export type Capability =
  | 'view_orders' | 'view_errors' | 'view_alerts' | 'view_audit' | 'view_integrations'
  | 'view_team' | 'retry_failures' | 'resolve_failures' | 'handle_alerts'
  | 'manage_integrations' | 'manage_members' | 'manage_settings' | 'export_csv' | 'export_audit';

const MATRIX: Record<OrgRole, readonly Capability[]> = {
  admin: [
    'view_orders', 'view_errors', 'view_alerts', 'view_audit', 'view_integrations', 'view_team',
    'retry_failures', 'resolve_failures', 'handle_alerts', 'manage_integrations',
    'manage_members', 'manage_settings', 'export_csv', 'export_audit',
  ],
  operator: [
    'view_orders', 'view_errors', 'view_alerts', 'view_integrations', 'view_team',
    'retry_failures', 'resolve_failures', 'handle_alerts', 'export_csv',
  ],
  auditor: [
    'view_orders', 'view_errors', 'view_alerts', 'view_audit', 'view_team',
    'export_csv', 'export_audit',
  ],
};

/** Capacidades que además exigen MFA (aal2) en el servidor. */
const REQUIRES_MFA: ReadonlySet<Capability> = new Set([
  'manage_integrations', 'manage_members', 'manage_settings',
]);

export function can(role: OrgRole | null | undefined, cap: Capability): boolean {
  return !!role && MATRIX[role].includes(cap);
}

export function requiresMfa(cap: Capability): boolean {
  return REQUIRES_MFA.has(cap);
}

export type Denial = 'role' | 'mfa' | null;

/** Por qué una acción está deshabilitada (para mostrar un tooltip claro). */
export function denialReason(
  role: OrgRole | null | undefined, cap: Capability, aal: 'aal1' | 'aal2',
): Denial {
  if (!can(role, cap)) return 'role';
  if (requiresMfa(cap) && aal !== 'aal2') return 'mfa';
  return null;
}
