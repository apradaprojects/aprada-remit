import type { SupabaseClient } from "@supabase/supabase-js";
import { isDemo } from "@/lib/env";
import { sealIdentifier } from "@/modules/security/sealed";
import { runDemoChunk, type DemoCursor } from "./runner";

/**
 * Generación del historial de demostración desde el mantenimiento programado.
 * Solo actúa en el entorno demo y cuando alguien con acceso a la base de datos
 * lo ha pedido expresamente (platform_settings.demo_history_tools.requested = true).
 * Así se puede generar sin abrir el Back Office; el progreso se ve igual en /admin/demo.
 */
export async function runRequestedDemoHistory(db: SupabaseClient, budgetMs = 200_000) {
  if (!isDemo) return null;
  const { data, error } = await db.rpc("system_demo_status");
  if (error || !data) return null;
  const progress = ((data as { progress?: unknown }).progress ?? {}) as Partial<DemoCursor> & { requested?: boolean };
  if (!progress.requested) return null;
  const cursor = progress.phase ? (progress as DemoCursor) : null;
  if (cursor?.phase === "done") return null;
  const result = await runDemoChunk({ db, seal: sealIdentifier }, cursor, budgetMs);
  const requested = result.cursor.phase !== "done";
  const saved = await db.rpc("system_demo_progress", { p: { ...result.cursor, requested } });
  if (saved.error) throw new Error(saved.error.message);
  const { phase, next, done, failed } = result.cursor;
  return { phase, next, total: result.total, done, failed, log: result.log.slice(-5) };
}
