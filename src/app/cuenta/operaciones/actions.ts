"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/modules/access/guards";
import { rpcErrorCode, rpcErrorMessage } from "@/modules/security/rpc-error";
import type { ActionState } from "@/components/form/action-state";

/**
 * Acepta una cotización vigente y crea la orden. Todo lo económico (tasa, comisión,
 * importe a recibir) viene congelado de la cotización en la BD: el navegador solo
 * envía qué cotización y qué beneficiario. Idempotente: repetir devuelve la misma orden.
 */
export async function confirmOrderAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser("/cuenta/enviar");
  const quoteId = z.uuid().safeParse(formData.get("quoteId"));
  const beneficiaryId = z.uuid().safeParse(formData.get("beneficiaryId"));
  if (!quoteId.success) return { error: "Solicitud no válida." };
  if (!beneficiaryId.success) return { fieldErrors: { beneficiaryId: "Elige el beneficiario." } };
  if (formData.get("accept") !== "on") return { fieldErrors: { accept: "Debes aceptar las condiciones." } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_order_from_quote", {
    p_quote_id: quoteId.data,
    p_beneficiary_id: beneficiaryId.data,
  });
  if (error || !data) {
    const code = rpcErrorCode(error);
    return { error: rpcErrorMessage(error), data: code ? { code } : undefined };
  }
  revalidatePath("/cuenta", "layout");
  redirect(`/cuenta/operaciones/${data as string}`);
}

export async function cancelOrderAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser("/cuenta/operaciones");
  const id = z.uuid().safeParse(formData.get("orderId"));
  if (!id.success) return { error: "Solicitud no válida." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_my_order", { p_order_id: id.data, p_reason: "Cancelada por el cliente" });
  if (error) return { error: rpcErrorMessage(error) };
  revalidatePath("/cuenta", "layout");
  return { ok: "Operación cancelada." };
}

export async function markNotificationsReadAction(formData: FormData): Promise<void> {
  await requireUser("/cuenta/notificaciones");
  const raw = formData.get("id");
  const id = raw ? z.uuid().safeParse(raw) : null;
  if (id && !id.success) return;
  const supabase = await createClient();
  await supabase.rpc("mark_my_notifications_read", { p_id: id?.data ?? null });
  revalidatePath("/cuenta", "layout");
}
