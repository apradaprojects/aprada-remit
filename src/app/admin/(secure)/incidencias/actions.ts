"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import { formValues, zodFieldErrors, type ActionState } from "@/components/form/action-state";

const openSchema = z.object({
  orderRef: z.string().trim().toUpperCase().max(40).optional().default(""),
  severity: z.enum(["low", "medium", "high", "critical"]),
  category: z.enum(["payment", "payout", "kyc", "fraud", "fx", "treasury", "technical", "other"]),
  title: z.string().trim().min(5, "Mínimo 5 caracteres").max(120),
  description: z.string().trim().min(10, "Mínimo 10 caracteres").max(2000),
});

export async function openIncidentAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("incidents.manage");
  const values = formValues(formData);
  const p = openSchema.safeParse(values);
  if (!p.success) return { fieldErrors: zodFieldErrors(p.error.issues), values };
  const d = p.data;
  const supabase = await createClient();
  let orderId: string | null = null;
  if (d.orderRef) {
    const { data } = await supabase.from("remittance_orders").select("id").eq("reference", d.orderRef).maybeSingle();
    if (!data) return { fieldErrors: { orderRef: "No existe una operación con esa referencia" }, values };
    orderId = data.id;
  }
  const { data: id, error } = await supabase.rpc("admin_open_incident", {
    p_order_id: orderId, p_severity: d.severity, p_category: d.category, p_title: d.title, p_description: d.description,
  });
  if (error || !id) return { error: rpcErrorMessage(error), values };
  revalidatePath("/admin", "layout");
  redirect(`/admin/incidencias/${id}`);
}

export async function updateIncidentAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("incidents.manage");
  const values = formValues(formData);
  const id = z.uuid().safeParse(formData.get("incidentId"));
  const status = z.enum(["open", "investigating", "resolved", "closed"]).safeParse(formData.get("status"));
  const assign = z.union([z.uuid(), z.literal("")]).safeParse(formData.get("assignTo") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 2000);
  if (!id.success || !status.success || !assign.success) return { error: "Solicitud no válida.", values };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_incident", {
    p_id: id.data, p_status: status.data, p_note: note || null, p_assign_to: assign.data || null,
  });
  if (error) return { error: rpcErrorMessage(error), values };
  revalidatePath("/admin", "layout");
  return { ok: "Incidencia actualizada." };
}
