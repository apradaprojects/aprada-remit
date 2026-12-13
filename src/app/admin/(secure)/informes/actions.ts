"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSystemClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { deliverReport } from "@/modules/reports/pipeline";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import { formValues, type ActionState } from "@/components/form/action-state";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida");

/** Genera (o regenera, si no se ha enviado) el informe de una fecha y su PDF. */
export async function generateReportAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("reports.manage");
  const date = dateSchema.safeParse(formData.get("date"));
  if (!date.success) return { error: "Fecha no válida." };
  const supabase = await createClient();
  const { data: id, error } = await supabase.rpc("admin_generate_daily_report", { p_date: date.data });
  if (error) return { error: rpcErrorMessage(error) };
  // El PDF se compone en servidor con el resumen recién guardado (cliente de sistema: Storage privado)
  const { ensureReportPdf } = await import("@/modules/reports/pipeline");
  try {
    await ensureReportPdf(createSystemClient(), id as string);
  } catch (e) {
    return { error: `Informe generado, pero el PDF falló: ${(e as Error).message}` };
  }
  revalidatePath("/admin/informes", "layout");
  return { ok: "Informe generado.", data: { date: date.data } };
}

export async function sendReportAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("reports.manage");
  const id = z.uuid().safeParse(formData.get("reportId"));
  if (!id.success) return { error: "Informe no válido." };
  const supabase = await createClient();
  // La BD autoriza (permiso + MFA), audita la petición y devuelve los destinatarios
  const { data: to, error } = await supabase.rpc("admin_request_report_send", { p_id: id.data });
  if (error) return { error: rpcErrorMessage(error) };
  try {
    const r = await deliverReport(createSystemClient(), id.data, (to as string[]) ?? []);
    revalidatePath("/admin/informes", "layout");
    return r.sent ? { ok: `Informe enviado a ${(to as string[]).length} destinatario(s).` } : { error: r.reason ?? "No se pudo enviar." };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function recipientsAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("reports.manage");
  const values = formValues(formData);
  const list = String(formData.get("recipients") ?? "").split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_report_recipients", { p_emails: list });
  if (error) return { error: rpcErrorMessage(error), values };
  revalidatePath("/admin/informes");
  return { ok: "Destinatarios guardados." };
}

const proposalSchema = z.object({
  currency: z.enum(["EUR", "USD", "CAD"]),
  source: z.string().regex(/^[a-z0-9_]{2,40}$/),
  margin: z.string().trim().transform((v) => v.replace(",", ".")).pipe(z.string().regex(/^\d{1,2}(\.\d{1,2})?$/, "Margen no válido")),
});

export async function proposalAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("rates.manage");
  const values = formValues(formData);
  const p = proposalSchema.safeParse(values);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Datos no válidos.", values };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_rate_proposal", { p_currency: p.data.currency, p_source_code: p.data.source, p_margin: p.data.margin });
  if (error) return { error: rpcErrorMessage(error), values };
  revalidatePath("/admin/informes");
  return { ok: `Referencia ${p.data.currency} guardada.` };
}
