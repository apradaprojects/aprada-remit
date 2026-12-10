import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSystemClient } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/server-env";

/**
 * Tareas periódicas del sistema (cada minuto): activar tasas programadas por un
 * administrador cuya hora ha llegado caducar cotizaciones vencidas y
 * marcar como vencidas las órdenes cuyo plazo de pago ha terminado.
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
  const [rates, quotes, orders] = await Promise.all([
    db.rpc("run_activate_due_rates"),
    db.rpc("run_expire_quotes"),
    db.rpc("run_expire_unpaid_orders"),
  ]);
  const failed = rates.error ?? quotes.error ?? orders.error;
  if (failed) return NextResponse.json({ ok: false, error: failed.message }, { status: 500 });
  return NextResponse.json({
    ok: true,
    activatedRates: rates.data,
    expiredQuotes: quotes.data,
    expiredOrders: orders.data,
    at: new Date().toISOString(),
  });
}
