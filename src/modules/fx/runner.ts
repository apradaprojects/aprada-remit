import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getFxAdapter } from "./adapters/registry";

const TIMEOUT_MS = 15_000;

export type FxRunResult = { code: string; ok: boolean; error?: string };

/**
 * Consulta las fuentes automáticas cuyo intervalo ha vencido (solo las habilitadas, con
 * API verificada y términos confirmados: lo decide la BD). Cada fuente es independiente:
 * si una falla se registra su error y no se usa el valor de ninguna otra.
 */
export async function runDueFxSources(db: SupabaseClient): Promise<FxRunResult[]> {
  const { data: due, error } = await db.rpc("system_fx_due_sources");
  if (error) throw new Error(error.message);
  const results: FxRunResult[] = [];
  for (const s of (due ?? []) as { code: string; adapter_key: string }[]) {
    const adapter = getFxAdapter(s.adapter_key, s.code);
    if (!adapter.isAutomated()) continue;
    const r = await adapter.fetchLatest(AbortSignal.timeout(TIMEOUT_MS)).catch((e: Error) => ({
      ok: false as const, error: `Fallo del adaptador: ${e.message}`.slice(0, 300), retriable: true,
    }));
    const { error: recErr } = await db.rpc("system_record_fx_fetch", r.ok
      ? {
          p_source_code: s.code, p_ok: true, p_value: r.observation.value,
          p_observed_at: r.observation.observedAt.toISOString(),
          p_valid_from: r.observation.validFrom?.toISOString() ?? null,
          p_raw: (r.observation.rawPayload ?? null) as object | null, p_error: null,
        }
      : { p_source_code: s.code, p_ok: false, p_value: null, p_observed_at: null, p_valid_from: null, p_raw: null, p_error: r.error });
    results.push({ code: s.code, ok: r.ok && !recErr, error: recErr?.message ?? (r.ok ? undefined : r.error) });
  }
  return results;
}
