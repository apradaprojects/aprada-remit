import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSystemClient } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/server-env";

/**
 * Tareas periódicas del sistema (cada minuto): activar tasas programadas por un
 * administrador cuya hora ha llegado y caducar cotizaciones vencidas.
 * Protegido con CRON_SECRET (cabecera Authorization: Bearer …).
 */
function authorized(request: NextRequest): boolean {
  const secret = serverEnv().CRON_SECRET;
  if (!secret) return false;
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const db = createSystemClient();
  const [rates, quotes] = await Promise.all([db.rpc("run_activate_due_rates"), db.rpc("run_expire_quotes")]);
  if (rates.error || quotes.error) {
    return NextResponse.json({ ok: false, error: rates.error?.message ?? quotes.error?.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, activatedRates: rates.data, expiredQuotes: quotes.data, at: new Date().toISOString() });
}
