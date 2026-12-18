import "server-only";
import { createHmac } from "node:crypto";
import { createSystemClient } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/server-env";
import { createMemoryRateLimiter, type RateLimiter } from "./rate-limit";

/**
 * Límite de peticiones compartido entre instancias: el contador vive en Postgres
 * (public.system_rate_limit, atómico). La clave se resume con HMAC antes de salir del
 * servidor: nunca se guarda una IP ni un correo en claro.
 * Si la BD no responde se usa un limitador en memoria de la instancia (degradación segura:
 * se sigue limitando, solo que por instancia) y se deja constancia en el registro.
 */
export type Scope = "login" | "register" | "recover" | "preview" | "proof_upload" | "kyc_upload" | "public_view" | "report_pdf" | "quote" | "otp_send" | "otp_verify" | "tracking" | "whatsapp" | "whatsapp_link";

const fallbacks = new Map<string, RateLimiter>();

export async function rateLimit(scope: Scope, key: string, limit: number, windowSeconds: number) {
  const hash = createHmac("sha256", serverEnv().FIELD_HASH_KEY).update(`${scope}:${key.toLowerCase()}`).digest("hex").slice(0, 40);
  try {
    const { data, error } = await createSystemClient().rpc("system_rate_limit", {
      p_scope: scope, p_key_hash: hash, p_limit: limit, p_window_seconds: windowSeconds,
    });
    if (error) throw new Error(error.message);
    const row = (data as { allowed: boolean; remaining: number; retry_after_seconds: number }[])[0];
    return { allowed: row.allowed, remaining: row.remaining, retryAfterSeconds: row.retry_after_seconds };
  } catch (e) {
    console.warn(`[rate-limit] BD no disponible, límite por instancia (${scope}): ${(e as Error).message}`);
    const id = `${scope}:${limit}:${windowSeconds}`;
    if (!fallbacks.has(id)) fallbacks.set(id, createMemoryRateLimiter(limit, windowSeconds * 1000));
    return fallbacks.get(id)!.check(hash);
  }
}

/** Límites de la aplicación (centralizados para el informe de seguridad). */
export const LIMITS = {
  login: [10, 15 * 60],          // por IP + correo
  loginIp: [50, 15 * 60],        // por IP (relleno de credenciales con muchos correos)
  register: [10, 60 * 60],       // por IP
  recover: [5, 60 * 60],         // por IP y por correo
  preview: [120, 60],            // calculadora pública, por IP
  proofUpload: [20, 60 * 60],    // por usuario
  kycUpload: [20, 60 * 60],      // por usuario
  publicView: [60, 60],          // páginas públicas de tasas, por IP
  reportPdf: [30, 60 * 60],      // descargas de PDF, por usuario
  otpSend: [5, 60 * 60],         // códigos de envío exprés, por IP y por correo
  otpVerify: [10, 15 * 60],      // intentos de código, por IP + correo
  tracking: [60, 60],            // enlaces de seguimiento, por IP
} as const satisfies Record<string, readonly [number, number]>;
