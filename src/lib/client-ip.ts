import "server-only";
import { headers } from "next/headers";

/**
 * IP del cliente para límites de peticiones. En Vercel, x-vercel-forwarded-for y x-real-ip
 * las fija la plataforma (el cliente no puede falsearlas); x-forwarded-for solo se usa como
 * último recurso (desarrollo local o proxy propio de confianza).
 */
export function ipFrom(h: Headers): string {
  return (
    h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip")?.trim() ||
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local"
  );
}

export async function clientIp(): Promise<string> {
  return ipFrom(await headers());
}
