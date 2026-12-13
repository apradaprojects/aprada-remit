import "server-only";
import { cookies, headers } from "next/headers";
import type { SourceCurrency } from "@/lib/money";
import { CURRENCY_COOKIE, currencyForCountry, isSourceCurrency } from "@/lib/region";

/**
 * Moneda de envío inicial del visitante:
 *  1. la que ya eligió (cookie),
 *  2. el país de su conexión (cabecera x-vercel-ip-country que añade Vercel; no se guarda la IP),
 *  3. si no se sabe, `detected: false` y el navegador lo intenta con su idioma/región.
 */
export async function detectSendCurrency(): Promise<{ currency: SourceCurrency; detected: boolean }> {
  const saved = (await cookies()).get(CURRENCY_COOKIE)?.value;
  if (isSourceCurrency(saved)) return { currency: saved, detected: true };
  const byIp = currencyForCountry((await headers()).get("x-vercel-ip-country"));
  if (byIp) return { currency: byIp, detected: true };
  return { currency: "EUR", detected: false };
}
