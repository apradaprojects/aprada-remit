"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createSystemClient } from "@/lib/supabase/admin";
import { requireUser } from "@/modules/access/guards";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import type { ActionState } from "@/components/form/action-state";

const passwordSchema = z.string().min(10).max(128).regex(/[a-z]/).regex(/[A-Z]/).regex(/\d/);
const addressSchema = z.object({
  addressLine1: z.string().trim().min(3, "Obligatorio").max(160),
  city: z.string().trim().min(1, "Obligatorio").max(80),
  postalCode: z.string().trim().min(3, "Obligatorio").max(16),
});

/**
 * Paso a cuenta completa: dirección (la pide el registro completo), contraseña en Auth y, solo
 * si ambas se guardaron, el servidor quita los límites exprés con la clave de sistema.
 */
export async function completeRegistrationAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser("/cuenta/expres");
  const values = Object.fromEntries(["addressLine1", "city", "postalCode"].map((k) => [k, String(formData.get(k) ?? "")]));
  const fieldErrors: Record<string, string> = {};
  const addr = addressSchema.safeParse(values);
  if (!addr.success) for (const i of addr.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
  const password = String(formData.get("password") ?? "");
  if (!passwordSchema.safeParse(password).success) fieldErrors.password = "Mínimo 10 caracteres, con mayúsculas, minúsculas y números.";
  else if (password !== String(formData.get("confirm") ?? "")) fieldErrors.confirm = "Las contraseñas no coinciden.";
  if (!addr.success || Object.keys(fieldErrors).length) return { fieldErrors, values };

  const supabase = await createClient();
  const { data: p } = await supabase
    .from("user_profiles")
    .select("first_name, last_name, phone, country_of_residence, address_line2, region, preferred_locale")
    .eq("user_id", user.id)
    .single();
  if (!p) return { error: "No se encontró tu perfil.", values };
  const { error: profileError } = await supabase.rpc("update_my_profile", {
    p_first_name: p.first_name,
    p_last_name: p.last_name,
    p_phone: p.phone,
    p_country_of_residence: p.country_of_residence,
    p_address_line1: addr.data.addressLine1,
    p_address_line2: p.address_line2,
    p_city: addr.data.city,
    p_postal_code: addr.data.postalCode,
    p_region: p.region,
    p_preferred_locale: p.preferred_locale ?? "es",
  });
  if (profileError) return { error: rpcErrorMessage(profileError), values };

  const { error: authError } = await supabase.auth.updateUser({ password });
  if (authError) {
    return { error: authError.code === "weak_password" ? "Contraseña demasiado débil o conocida. Elige otra." : "No se pudo guardar la contraseña.", values };
  }
  const { error } = await createSystemClient().rpc("system_complete_express_registration", { p_user_id: user.id });
  if (error) return { error: rpcErrorMessage(error), values };
  revalidatePath("/cuenta", "layout");
  return { ok: "¡Listo! Tu cuenta ya es completa: entra con tu email y contraseña y sin los límites del envío exprés." };
}
