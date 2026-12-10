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
  return { id: data.claims.sub as string, email: (data.claims.email as string | undefined) ?? null, aal: data.claims.aal };
});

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
  if (permission && !access.permissions.includes(permission)) redirect("/admin?denied=1");
  return access;
}
