"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/modules/access/guards";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import { KYC_FILE_KINDS } from "@/modules/kyc/files";
import type { ActionState } from "@/components/form/action-state";

const filesSchema = z
  .array(z.object({ kind: z.enum(KYC_FILE_KINDS), path: z.string().max(200) }))
  .min(2)
  .max(3);

export async function submitVerificationAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser("/cuenta/verificacion");
  let files: unknown;
  try {
    files = JSON.parse(String(formData.get("files") ?? "[]"));
  } catch {
    return { error: "Solicitud no válida." };
  }
  const parsed = filesSchema.safeParse(files);
  if (!parsed.success) return { error: "Adjunta el anverso del documento y un selfie." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_identity_verification", { p_files: parsed.data });
  if (error) return { error: rpcErrorMessage(error) };
  revalidatePath("/cuenta", "layout");
  return { ok: "Documentación enviada. Te avisaremos cuando la revisemos." };
}
