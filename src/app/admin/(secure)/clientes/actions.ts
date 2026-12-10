"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import type { ActionState } from "@/components/form/action-state";

export async function reviewIdentityAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("kyc.review");
  const id = z.uuid().safeParse(formData.get("verificationId"));
  const decision = z.enum(["approve", "reject", "start_review"]).safeParse(formData.get("decision"));
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 300);
  if (!id.success || !decision.success) return { error: "Solicitud no válida." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_review_identity", {
    p_verification_id: id.data,
    p_decision: decision.data,
    p_reason: reason || null,
  });
  if (error) return { error: rpcErrorMessage(error) };
  revalidatePath("/admin/clientes", "layout");
  return {
    ok: decision.data === "approve" ? "Identidad aprobada." : decision.data === "reject" ? "Verificación rechazada." : "Marcada en revisión.",
  };
}
