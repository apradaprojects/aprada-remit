"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/money";
import { requireStaff } from "@/modules/access/guards";
import { ORDER_STATUSES, statusPermission } from "@/modules/orders/status";
import { openIdentifier } from "@/modules/security/sealed";
import { rpcErrorCode, rpcErrorMessage } from "@/modules/security/rpc-error";
import type { ActionState } from "@/components/form/action-state";

const transitionSchema = z.object({
  orderId: z.uuid(),
  to: z.enum(ORDER_STATUSES),
  version: z.coerce.number().int().positive(),
  reason: z.string().trim().max(500).optional().default(""),
});

/**
 * Cambio manual de estado. La BD valida: permiso + MFA, matriz de transiciones, versión
 * esperada (si otro operador cambió la orden, se rechaza con STALE), motivo obligatorio
 * y control de cuatro ojos. Queda en el historial inmutable con autor y motivo.
 */
export async function transitionOrderAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("orders.read");
  const parsed = transitionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Solicitud no válida." };
  const { orderId, to, version, reason } = parsed.data;
  await requireStaff(statusPermission(to));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_transition_order", {
    p_order_id: orderId,
    p_to: to,
    p_reason: reason || null,
    p_expected_version: version,
  });
  if (error) return { error: rpcErrorMessage(error), data: { code: rpcErrorCode(error) } };
  revalidatePath("/admin/operaciones", "layout");
  return { ok: "Estado actualizado." };
}

/**
 * Datos bancarios completos del beneficiario para ejecutar el pago manual. La BD
 * comprueba permiso y estado, y registra el acceso en auditoría; el descifrado se hace
 * aquí (la clave nunca sale del servidor) y solo se devuelve a esta sesión.
 */
export async function revealPayoutDetailsAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("orders.approve_payout");
  const id = z.uuid().safeParse(formData.get("orderId"));
  if (!id.success) return { error: "Solicitud no válida." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_payout_details", { p_order_id: id.data });
  if (error || !data) return { error: rpcErrorMessage(error) };
  const d = data as {
    payout_method: string; bank_code: string; account_type: string | null; account_number_enc: string | null;
    pago_movil_phone: string | null; holder_document_type: string | null; holder_document_enc: string | null;
    amount_ves: number; reference: string;
  };
  const { data: bank } = await supabase.from("ve_banks").select("name").eq("code", d.bank_code).maybeSingle();
  try {
    return {
      data: {
        method: d.payout_method === "pago_movil" ? "Pago Móvil" : "Transferencia",
        bank: `${d.bank_code} · ${bank?.name ?? ""}`,
        accountType: d.account_type === "ahorro" ? "Ahorro" : d.account_type === "corriente" ? "Corriente" : d.account_type,
        accountNumber: openIdentifier(d.account_number_enc),
        phone: d.pago_movil_phone,
        holderDocument: d.holder_document_enc ? `${d.holder_document_type ?? ""}-${openIdentifier(d.holder_document_enc)}` : null,
        amountVes: formatMoney(d.amount_ves, "VES"),
        reference: d.reference,
      },
    };
  } catch {
    return { error: "No se pudieron descifrar los datos. Revisa la clave de cifrado del servidor." };
  }
}
