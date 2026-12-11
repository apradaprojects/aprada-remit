"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { clientIp } from "@/lib/client-ip";
import { publicEnv } from "@/lib/env";
import { LIMITS, rateLimit } from "@/lib/rate-limit-server";
import { registerDevice } from "@/modules/express/server";

/**
 * Envío exprés: entrada SIN contraseña con un código de un solo uso enviado al email
 * (Supabase Auth, OTP). El correo del paso 1 viaja al paso 2 en una cookie httpOnly corta.
 * Los mensajes son genéricos: no revelan si un correo ya existe.
 */
export type ExpressState = { error?: string; fieldErrors?: Record<string, string>; values?: Record<string, string> };

const EMAIL_COOKIE = "ar_express_email";
const TERMS_VERSION = "2026-12-demo";

const startSchema = z.object({
  firstName: z.string().trim().min(1, "Obligatorio").max(80),
  lastName: z.string().trim().min(1, "Obligatorio").max(80),
  email: z.email("Email no válido").max(254),
  phone: z.string().trim().regex(/^\+[1-9]\d{6,14}$/, "Formato internacional: +34 600 000 000"),
  country: z.string().regex(/^[A-Z]{2}$/, "Elige un país"),
  acceptTerms: z.literal("on", { message: "Debes aceptar las condiciones" }),
  acceptPrivacy: z.literal("on", { message: "Debes aceptar el aviso de privacidad" }),
});
const loginSchema = z.object({ email: z.email("Email no válido").max(254) });

async function sendCode(email: string, createUser: boolean, data?: Record<string, unknown>): Promise<string | null> {
  const ip = await clientIp();
  const [byIp, byEmail] = await Promise.all([
    rateLimit("otp_send", `ip:${ip}`, ...LIMITS.otpSend),
    rateLimit("otp_send", `email:${email}`, ...LIMITS.otpSend),
  ]);
  if (!byIp.allowed || !byEmail.allowed) return "Has pedido demasiados códigos. Espera unos minutos.";
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: createUser,
      emailRedirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}/auth/callback?next=/cuenta/expres`,
      data,
    },
  });
  // Un correo no registrado en modo «entrar» no es un error visible (no se revela si existe)
  if (error && error.status === 429) return "Has pedido demasiados códigos. Espera unos minutos.";
  if (error && createUser) return "No se pudo enviar el código. Inténtalo de nuevo.";
  (await cookies()).set(EMAIL_COOKIE, email, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/envio-expres", maxAge: 15 * 60,
  });
  return null;
}

export async function startExpressAction(_: ExpressState, formData: FormData): Promise<ExpressState> {
  const raw = Object.fromEntries(["firstName", "lastName", "email", "phone", "country", "acceptTerms", "acceptPrivacy"]
    .map((k) => [k, String(formData.get(k) ?? "")]));
  const values = { ...raw, phone: raw.phone.replace(/[\s-]/g, ""), email: raw.email.trim().toLowerCase() };
  const p = startSchema.safeParse({ ...values, acceptTerms: raw.acceptTerms || undefined, acceptPrivacy: raw.acceptPrivacy || undefined });
  if (!p.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of p.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
    return { error: "Revisa los datos marcados.", fieldErrors, values };
  }
  const d = p.data;
  const err = await sendCode(d.email, true, {
    express: true, first_name: d.firstName, last_name: d.lastName, phone: d.phone, country_of_residence: d.country,
    locale: "es", terms_accepted: true, privacy_accepted: true, terms_version: TERMS_VERSION,
  });
  if (err) return { error: err, values };
  redirect("/envio-expres/codigo");
}

export async function expressLoginAction(_: ExpressState, formData: FormData): Promise<ExpressState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const p = loginSchema.safeParse({ email });
  if (!p.success) return { fieldErrors: { email: "Email no válido" }, values: { email } };
  const err = await sendCode(p.data.email, false);
  if (err) return { error: err, values: { email } };
  redirect("/envio-expres/codigo");
}

export async function resendCodeAction(): Promise<ExpressState> {
  const email = (await cookies()).get(EMAIL_COOKIE)?.value;
  if (!email) redirect("/envio-expres");
  const err = await sendCode(email, false);
  return err ? { error: err } : { error: undefined, values: { resent: "1" } };
}

export async function verifyCodeAction(_: ExpressState, formData: FormData): Promise<ExpressState> {
  const jar = await cookies();
  const email = jar.get(EMAIL_COOKIE)?.value;
  if (!email) redirect("/envio-expres");
  const token = String(formData.get("code") ?? "").replace(/\s/g, "");
  if (!/^\d{6,10}$/.test(token)) return { fieldErrors: { code: "Introduce el código de 6 cifras del email." } };
  const ip = await clientIp();
  if (!(await rateLimit("otp_verify", `${ip}:${email}`, ...LIMITS.otpVerify)).allowed) {
    return { error: "Demasiados intentos. Pide un código nuevo dentro de unos minutos." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error || !data.user) return { fieldErrors: { code: "Código incorrecto o caducado." } };
  jar.delete({ name: EMAIL_COOKIE, path: "/envio-expres" });
  const { data: access } = await supabase.rpc("my_access");
  if ((access as { is_staff?: boolean } | null)?.is_staff) redirect("/admin/mfa");
  await registerDevice(data.user.id);
  const { data: u } = await supabase.from("users").select("is_express").eq("id", data.user.id).single();
  redirect(u?.is_express ? "/cuenta/expres" : "/cuenta");
}
