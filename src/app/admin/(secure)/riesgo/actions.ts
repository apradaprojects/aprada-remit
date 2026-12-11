"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import type { ActionState } from "@/components/form/action-state";

/** Revisión de una alerta de riesgo: queda firmada, auditada y no se puede cambiar. */
export async function reviewRiskAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("risk.manage");
  const id = z.uuid().safeParse(formData.get("id"));
  const decision = z.enum(["dismissed", "confirmed"]).safeParse(formData.get("decision"));
  const note = z.string().trim().min(10, "Explica la revisión (mínimo 10 caracteres).").max(1000).safeParse(formData.get("note"));
  if (!id.success || !decision.success) return { error: "Petición no válida." };
  if (!note.success) return { error: note.error.issues[0].message, values: { note: String(formData.get("note") ?? "") } };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_review_risk_alert", {
    p_id: id.data, p_decision: decision.data, p_note: note.data, p_open_incident: formData.get("incident") === "on",
  });
  if (error) return { error: rpcErrorMessage(error), values: { note: note.data } };
  revalidatePath("/admin", "layout");
  return { ok: decision.data === "dismissed" ? "Alerta descartada." : "Alerta confirmada." };
}
