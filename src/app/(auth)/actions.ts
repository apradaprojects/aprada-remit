"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { clientIp } from "@/lib/client-ip";
import { LIMITS, rateLimit } from "@/lib/rate-limit-server";
import { safeInternalPath } from "@/lib/safe-path";
import { getDictionary } from "@/lib/i18n";
import { publicEnv } from "@/lib/env";
import { registerDevice } from "@/modules/express/server";

export type FormState = {
  error?: string;
  fieldErrors?: Record<string, string>;
  info?: string;
  /** Valores para repintar el formulario tras un error (nunca la contraseña) */
  values?: Record<string, string>;
};

const TERMS_VERSION = "2026-12-demo";

/** Solo rutas internas para evitar redirecciones abiertas */
function safeNext(value: FormDataEntryValue | null): string | null {
  return safeInternalPath(value);
}

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});

export async function loginAction(_: FormState, formData: FormData): Promise<FormState> {
  const { t } = await getDictionary();
  const parsed = loginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  const values = { email: String(formData.get("email") ?? "") };
  if (!parsed.success) return { error: t.auth.invalidCredentials, values };

  const ip = await clientIp();
  const [byAccount, byIp] = await Promise.all([
    rateLimit("login", `${ip}:${parsed.data.email}`, ...LIMITS.login),
    rateLimit("login", `ip:${ip}`, ...LIMITS.loginIp),
  ]);
  if (!byAccount.allowed || !byIp.allowed) return { error: t.auth.tooManyAttempts, values };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Mensaje genérico: no revelar si el correo existe
    return { error: error.status === 429 ? t.auth.tooManyAttempts : t.auth.invalidCredentials, values };
  }

  const { data: access } = await supabase.rpc("my_access");
  const isStaff = Boolean((access as { is_staff?: boolean } | null)?.is_staff);
  if (!isStaff) {
    const { data: u } = await supabase.auth.getUser();
    if (u.user) await registerDevice(u.user.id);
  }
  // El personal siempre pasa por el segundo factor antes de entrar al Back Office
  redirect(isStaff ? "/admin/mfa" : (safeNext(formData.get("next")) ?? "/cuenta"));
}

const passwordSchema = z
  .string()
  .min(10)
  .max(128)
  .regex(/[a-z]/)
  .regex(/[A-Z]/)
  .regex(/\d/);

const registerSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.email().max(254),
  phone: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{6,14}$/),
  country: z.string().regex(/^[A-Z]{2}$/),
  password: passwordSchema,
  acceptTerms: z.literal("on"),
  acceptPrivacy: z.literal("on"),
});

export async function registerAction(_: FormState, formData: FormData): Promise<FormState> {
  const { locale, t } = await getDictionary();
  const raw = Object.fromEntries(
    ["firstName", "lastName", "email", "phone", "country", "password", "acceptTerms", "acceptPrivacy"].map((k) => [
      k,
      formData.get(k) ?? undefined,
    ]),
  );
  const parsed = registerSchema.safeParse({ ...raw, phone: String(raw.phone ?? "").replace(/[\s-]/g, "") });
  const values = Object.fromEntries(
    Object.entries(raw)
      .filter(([k]) => k !== "password")
      .map(([k, v]) => [k, String(v ?? "")]),
  );
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] = "invalid";
    const onlyPassword = Object.keys(fieldErrors).every((k) => k === "password");
    return { error: onlyPassword ? t.auth.passwordHint : t.auth.genericError, fieldErrors, values };
  }

  const ip = await clientIp();
  if (!(await rateLimit("register", ip, ...LIMITS.register)).allowed) return { error: t.auth.tooManyAttempts, values };

  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: d.email,
    password: d.password,
    options: {
      emailRedirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}/auth/callback?next=/cuenta`,
      data: {
        first_name: d.firstName,
        last_name: d.lastName,
        phone: d.phone,
        country_of_residence: d.country,
        locale,
        terms_accepted: true,
        privacy_accepted: true,
        terms_version: TERMS_VERSION,
      },
    },
  });
  if (error) {
    if (error.code === "weak_password") return { error: t.auth.passwordHint, fieldErrors: { password: "weak" }, values };
    return { error: error.status === 429 ? t.auth.tooManyAttempts : t.auth.genericError, values };
  }
  // Con confirmación de email activada no hay sesión todavía
  if (!data.session) return { info: t.auth.checkEmail };
  redirect("/cuenta");
}
