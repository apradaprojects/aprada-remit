"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createSystemClient } from "@/lib/supabase/admin";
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
  if (decision.data !== "start_review") await deleteSelfie(id.data);
  revalidatePath("/admin/clientes", "layout");
  return {
    ok: decision.data === "approve" ? "Identidad aprobada." : decision.data === "reject" ? "Verificación rechazada." : "Marcada en revisión.",
  };
}

/**
 * La selfie solo sirve para comprobar que el documento es de quien lo presenta: tras la
 * decisión se borra del almacenamiento (aviso de privacidad). El documento se conserva el
 * plazo legal. Si el borrado falla, queda en el registro del servidor y se reintenta en la
 * siguiente revisión; nunca bloquea la decisión ya tomada.
 */
async function deleteSelfie(verificationId: string) {
  const sys = createSystemClient();
  const { data: v } = await sys.from("identity_verifications").select("metadata").eq("id", verificationId).single();
  const files = ((v?.metadata as { files?: Array<{ kind: string; path?: string }> } | null)?.files ?? [])
    .filter((f) => f.kind === "selfie" && f.path);
  for (const f of files) {
    const { error } = await sys.storage.from("kyc-documents").remove([f.path!]);
    if (error) {
      console.error("selfie_delete", error.message);
      continue;
    }
    const { error: markError } = await sys.rpc("system_mark_kyc_file_deleted", { p_verification_id: verificationId, p_path: f.path });
    if (markError) console.error("selfie_mark", markError.message);
  }
}
