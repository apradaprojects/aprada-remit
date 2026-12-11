"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { ROLES } from "@/modules/access/permissions";
import { rpcErrorMessage } from "@/modules/security/rpc-error";

export type StaffActionState = { error?: string; ok?: string };

const assignSchema = z.object({ email: z.email(), role: z.enum(ROLES) });

/**
 * Asigna un rol. La autorización real la hace la función SQL admin_assign_role
 * (permiso staff.manage + MFA), ejecutada con la sesión del usuario para auditar al autor.
 */
export async function assignRoleAction(_: StaffActionState, formData: FormData): Promise<StaffActionState> {
  await requireStaff("staff.manage");
  const parsed = assignSchema.safeParse({ email: formData.get("email"), role: formData.get("role") });
  if (!parsed.success) return { error: "Datos no válidos." };

  const supabase = await createClient();
  const { data: user } = await supabase.from("users").select("id").ilike("email", parsed.data.email).maybeSingle();
  if (!user) return { error: "No existe ningún usuario registrado con ese correo." };

  const { error } = await supabase.rpc("admin_assign_role", { p_user_id: user.id, p_role_code: parsed.data.role });
  if (error) return { error: rpcErrorMessage(error) };
  revalidatePath("/admin/equipo");
  return { ok: "Rol asignado." };
}

export async function revokeRoleAction(formData: FormData) {
  await requireStaff("staff.manage");
  const userId = z.uuid().parse(formData.get("userId"));
  const role = z.enum(ROLES).parse(formData.get("role"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_revoke_role", { p_user_id: userId, p_role_code: role });
  if (error) throw new Error(rpcErrorMessage(error));
  revalidatePath("/admin/equipo");
}
