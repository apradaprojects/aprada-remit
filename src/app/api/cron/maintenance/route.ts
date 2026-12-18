import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSystemClient } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/server-env";
import { runRequestedDemoHistory } from "@/modules/demo/cron";
import { runDueFxSources } from "@/modules/fx/runner";
import { runRadar } from "@/modules/radar/runner";
import { runScheduledReport } from "@/modules/reports/pipeline";
import { drainWhatsappOutbox } from "@/modules/whatsapp/server";

/**
 * Tareas periódicas del sistema (cada minuto): activar tasas programadas por un
 * administrador cuya hora ha llegado caducar cotizaciones vencidas y
 * marcar como vencidas las órdenes cuyo plazo de pago ha terminado, caducar publicaciones,
 * consultar las fuentes FX automáticas verificadas, enviar avisos por WhatsApp, actualizar Radar P2P y generar el informe diario (08:00 Madrid).
 * Protegido con CRON_SECRET (cabecera Authorization: Bearer …).
 */
// El historial de demostración (solo demo, bajo petición) puede necesitar varios minutos
export const maxDuration = 300;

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
  const [rates, quotes, orders, pubs, stale, limits] = await Promise.all([
    db.rpc("run_activate_due_rates"),
    db.rpc("run_expire_quotes"),
    db.rpc("run_expire_unpaid_orders"),
    db.rpc("run_expire_publications"),
    db.rpc("run_fx_mark_stale"),
    db.rpc("run_rate_limit_cleanup"),
  ]);
  const failed = rates.error ?? quotes.error ?? orders.error ?? pubs.error ?? stale.error ?? limits.error;
  if (failed) return NextResponse.json({ ok: false, error: failed.message }, { status: 500 });
  // Tareas con red: un fallo se registra en su tabla y no bloquea el resto
  const fx = await runDueFxSources(db).catch((e: Error) => [{ code: "*", ok: false, error: e.message }]);
  const radar = await runRadar(db).catch((e: Error) => [{ market: "*", ok: false, error: e.message }]);
  const report = await runScheduledReport(db).catch((e: Error) => ({ error: e.message }));
  const demoHistory = await runRequestedDemoHistory(db).catch((e: Error) => ({ error: e.message }));
  const whatsapp = await drainWhatsappOutbox(db).catch((e: Error) => ({ error: e.message }));
  const whatsappCleanup = await db.rpc("run_whatsapp_cleanup");
  return NextResponse.json({
    ok: true,
    activatedRates: rates.data,
    expiredQuotes: quotes.data,
    expiredOrders: orders.data,
    expiredPublications: pubs.data,
    fx,
    radar,
    report,
    demoHistory,
    whatsapp,
    whatsappCleanup: whatsappCleanup.error ? whatsappCleanup.error.message : whatsappCleanup.data,
    at: new Date().toISOString(),
  });
}
