import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { serverEnv } from "@/lib/server-env";
import { createSystemClient } from "@/lib/supabase/admin";

/**
 * Identificador de dispositivo para vincular identidades (envío exprés y antifraude).
 * Es un valor aleatorio en una cookie httpOnly; en la base de datos solo se guarda su HMAC,
 * nunca datos del navegador (sin huella digital, IP ni user agent).
 */
const DEVICE_COOKIE = "ar_dev";

export async function registerDevice(userId: string): Promise<void> {
  const jar = await cookies();
  let id = jar.get(DEVICE_COOKIE)?.value;
  if (!id || !/^[A-Za-z0-9_-]{32,64}$/.test(id)) {
    id = randomBytes(24).toString("base64url");
    jar.set(DEVICE_COOKIE, id, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 400 * 86400,
    });
  }
  const hash = createHmac("sha256", serverEnv().FIELD_HASH_KEY).update(`device:${id}`).digest("hex");
  // Un fallo aquí no debe impedir la entrada: se registra en el log del servidor
  const { error } = await createSystemClient().rpc("system_register_device", { p_user_id: userId, p_device_hash: hash });
  if (error) console.error("register_device", error.message);
}

/** Enlace de seguimiento sin sesión: HMAC de la orden, no se guarda nada en la BD */
export function trackingToken(orderId: string): string {
  return createHmac("sha256", serverEnv().FIELD_HASH_KEY).update(`tracking:${orderId}`).digest("base64url").slice(0, 32);
}

export function verifyTrackingToken(orderId: string, token: string): boolean {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return false;
  const a = Buffer.from(trackingToken(orderId));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
