"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import { deliverAgentReply } from "@/modules/whatsapp/server";
import type { ActionState } from "@/components/form/action-state";

/** Respuesta del equipo: la BD la registra con su autor (MFA + permiso); el servidor la entrega. */
export async function agentReplyAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("clients.manage");
  const id = z.uuid().safeParse(formData.get("handoffId"));
  const body = String(formData.get("body") ?? "").trim();
  if (!id.success) return { error: "Conversación no válida." };
  if (!body) return { fieldErrors: { body: "Escribe un mensaje." } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_whatsapp_reply", { p_handoff_id: id.data, p_body: body });
  if (error || !data) return { error: rpcErrorMessage(error) };
  const r = data as { message_id: number; transport: string };
  if (r.transport === "cloud") await deliverAgentReply(r.message_id);
  revalidatePath("/admin/whatsapp");
  return { ok: `Enviado ${Date.now()}` };
}

export async function closeHandoffAction(formData: FormData): Promise<void> {
  await requireStaff("clients.manage");
  const id = z.uuid().parse(formData.get("handoffId"));
  const supabase = await createClient();
  await supabase.rpc("admin_whatsapp_close", { p_handoff_id: id });
  revalidatePath("/admin/whatsapp");
}
