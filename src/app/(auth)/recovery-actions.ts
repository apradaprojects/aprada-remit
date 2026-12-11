"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { clientIp } from "@/lib/client-ip";
import { LIMITS, rateLimit } from "@/lib/rate-limit-server";
import { publicEnv } from "@/lib/env";
import type { ActionState } from "@/components/form/action-state";

const GENERIC = "Si el correo está registrado, recibirás un enlace para restablecer la contraseña en unos minutos.";

/** Solicitud de recuperación. Respuesta siempre genérica: no revela si el correo existe. */
export async function requestRecoveryAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const email = z.email().max(254).safeParse(String(formData.get("email") ?? "").trim().toLowerCase());
  if (!email.success) return { fieldErrors: { email: "Correo no válido." }, values: { email: String(formData.get("email") ?? "") } };
  const ip = await clientIp();
  const [byIp, byEmail] = await Promise.all([
    rateLimit("recover", `ip:${ip}`, ...LIMITS.recover),
    rateLimit("recover", `email:${email.data}`, ...LIMITS.recover),
  ]);
  if (!byIp.allowed || !byEmail.allowed) {
    return { ok: GENERIC };
  }
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(email.data, {
    redirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}/auth/callback?next=/restablecer`,
  });
  return { ok: GENERIC };
}

const passwordSchema = z
  .string()
  .min(10, "Mínimo 10 caracteres")
  .max(128)
  .regex(/[a-z]/, "Incluye una minúscula")
  .regex(/[A-Z]/, "Incluye una mayúscula")
  .regex(/\d/, "Incluye un número");

export async function resetPasswordAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const password = passwordSchema.safeParse(formData.get("password"));
  if (!password.success) return { fieldErrors: { password: password.error.issues[0].message } };
  if (formData.get("confirm") !== formData.get("password")) return { fieldErrors: { confirm: "Las contraseñas no coinciden." } };
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { error: "El enlace ha caducado. Solicita uno nuevo." };
  const { error } = await supabase.auth.updateUser({ password: password.data });
  if (error) {
    if (error.code === "same_password") return { fieldErrors: { password: "Debe ser distinta de la anterior." } };
    if (error.code === "weak_password") return { fieldErrors: { password: "Contraseña demasiado débil." } };
    return { error: "No se pudo cambiar la contraseña. Solicita un enlace nuevo." };
  }
  // Se cierra la sesión de recuperación en todos los dispositivos y se pide acceso de nuevo.
  await supabase.auth.signOut({ scope: "global" });
  redirect("/login?reset=1");
}
