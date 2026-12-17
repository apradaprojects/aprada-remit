"use server";

import { revalidatePath } from "next/cache";
import { isDemo } from "@/lib/env";
import { createSystemClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/modules/access/guards";
import { runDemoChunk, type DemoChunkResult, type DemoCursor } from "@/modules/demo/runner";
import { sealIdentifier } from "@/modules/security/sealed";

/**
 * Genera el historial de DEMOSTRACIÓN por tramos (cada llamada ~20 s).
 * Solo en el entorno demo, solo superadministradores con MFA, y solo si las
 * herramientas de demo están instaladas en la base de datos (supabase/demo/demo-history.sql).
 */
export async function runDemoHistoryAction(cursor: DemoCursor | null): Promise<DemoChunkResult | { error: string }> {
  const access = await requireStaff("settings.manage");
  if (!isDemo) return { error: "Solo disponible en el entorno de demostración." };
  if (!access.roles.includes("super_admin")) return { error: "Solo un superadministrador puede generar datos de demostración." };
  try {
    const result = await runDemoChunk({ db: createSystemClient(), seal: sealIdentifier }, cursor, 20_000);
    if (result.cursor.phase === "done") revalidatePath("/admin", "layout");
    return result;
  } catch (e) {
    return { error: (e as Error).message };
  }
}
