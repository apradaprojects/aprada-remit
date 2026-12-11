import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { AccessInfo, Permission } from "./permissions";

/** Usuario autenticado validando el JWT en servidor (getClaims). */
export const getCurrentUser = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  const amr = (data.claims.amr as { method: string; timestamp: number }[] | undefined) ?? [];
  const mfaAt = amr.filter((m) => m.method === "totp" || m.method === "mfa/totp").reduce((a, m) => Math.max(a, m.timestamp), 0);
  return { id: data.claims.sub as string, email: (data.claims.email as string | undefined) ?? null, aal: data.claims.aal, mfaAt: mfaAt || null };
});

/** El personal repite el segundo factor cada 12 h aunque la sesión siga abierta. */
export const STAFF_MFA_MAX_AGE_HOURS = 12;

export async function staffMfaFresh(): Promise<boolean> {
  const user = await getCurrentUser();
  if (!user?.mfaAt) return false;
  return Date.now() - user.mfaAt * 1000 < STAFF_MFA_MAX_AGE_HOURS * 3600_000;
}

export const getAccess = cache(async (): Promise<AccessInfo | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_access");
  if (error || !data) return null;
  const access = data as { user_id: string; is_staff: boolean; aal: string; roles: string[]; permissions: string[] };
  return {
    userId: access.user_id,
    isStaff: access.is_staff,
    aal: access.aal === "aal2" ? "aal2" : "aal1",
    roles: access.roles as AccessInfo["roles"],
    permissions: access.permissions as Permission[],
  };
});

export async function requireUser(next = "/cuenta") {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  return user;
}

/**
 * Acceso al Back Office: personal activo + MFA (AAL2) + permiso concreto.
 * La BD vuelve a comprobar lo mismo en RLS y en cada RPC (defensa en profundidad).
 */
export async function requireStaff(permission?: Permission) {
  const access = await getAccess();
  if (!access) redirect("/login?next=/admin");
  if (!access.isStaff) redirect("/cuenta");
  if (access.aal !== "aal2") redirect("/admin/mfa");
  if (!(await staffMfaFresh())) redirect("/admin/mfa?reverificar=1");
  if (permission && !access.permissions.includes(permission)) redirect("/admin?denied=1");
  return access;
}
