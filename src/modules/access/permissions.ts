/**
 * Catálogo de roles y permisos. Debe coincidir con supabase/seeds/01-base.sql
 * (una prueba de integración lo verifica contra la base de datos).
 */
export const PERMISSIONS = [
  "dashboard.read",
  "orders.read",
  "orders.manage",
  "orders.approve_payout",
  "clients.read",
  "clients.manage",
  "kyc.review",
  "beneficiaries.read",
  "beneficiaries.manage",
  "fx.read",
  "fx.manage",
  "rates.read",
  "rates.manage",
  "rates.activate",
  "treasury.read",
  "treasury.manage",
  "treasury.override_negative",
  "ledger.read",
  "ledger.adjust",
  "reports.read",
  "reports.manage",
  "publications.read",
  "publications.manage",
  "publications.approve",
  "risk.read",
  "risk.manage",
  "incidents.read",
  "incidents.manage",
  "audit.read",
  "staff.read",
  "staff.manage",
  "settings.manage",
  "radar.read",
  "radar.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLES = ["super_admin", "operations_admin", "finance_admin", "auditor"] as const;
export type RoleCode = (typeof ROLES)[number];

export const ROLE_LABELS: Record<RoleCode, string> = {
  super_admin: "Superadministrador",
  operations_admin: "Administrador de operaciones",
  finance_admin: "Administrador financiero",
  auditor: "Auditor (solo lectura)",
};

export interface AccessInfo {
  userId: string;
  isStaff: boolean;
  aal: "aal1" | "aal2";
  roles: RoleCode[];
  permissions: Permission[];
}

export function can(access: Pick<AccessInfo, "permissions">, permission: Permission): boolean {
  return access.permissions.includes(permission);
}
