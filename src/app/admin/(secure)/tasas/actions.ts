"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { rpcErrorCode, rpcErrorMessage } from "@/modules/security/rpc-error";
import { formValues, zodFieldErrors, type ActionState } from "@/components/form/action-state";
import { madridLocalToIso } from "@/lib/time";

const money = (msg = "Importe no válido") =>
  z
    .string()
    .trim()
    .transform((v) => v.replace(",", "."))
    .pipe(z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, msg));
const decimal = (scale: number, msg: string) =>
  z
    .string()
    .trim()
    .transform((v) => v.replace(",", "."))
    .pipe(z.string().regex(new RegExp(`^-?\\d{1,12}(\\.\\d{1,${scale}})?$`), msg));

const feeSchema = z.object({
  name: z.string().trim().min(3, "Mínimo 3 caracteres").max(80),
  currency: z.enum(["EUR", "USD", "CAD"]),
  payoutCurrency: z.enum(["VES", "USDT"]).default("VES"),
  fixedAmount: money(),
  percent: decimal(4, "Porcentaje no válido"),
  minFee: money(),
  maxFee: z.union([z.literal(""), money()]),
  minSend: money(),
  maxSend: money(),
});

export async function createFeeAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("rates.manage");
  const values = formValues(formData);
  const p = feeSchema.safeParse(values);
  if (!p.success) return { fieldErrors: zodFieldErrors(p.error.issues), values };
  const d = p.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_create_fee", {
    p_name: d.name,
    p_currency: d.currency,
    p_fixed_amount: d.fixedAmount,
    p_percent: d.percent,
    p_min_fee: d.minFee,
    p_max_fee: d.maxFee === "" ? null : d.maxFee,
    p_min_send_amount: d.minSend,
    p_max_send_amount: d.maxSend,
    p_payout_currency: d.payoutCurrency,
  });
  if (error) return { error: rpcErrorMessage(error), values };
  revalidatePath("/admin/tasas");
  return { ok: "Comisión creada. Se aplicará cuando se active una tasa que la use." };
}

const rateSchema = z
  .object({
    currency: z.enum(["EUR", "USD", "CAD"]),
    payoutCurrency: z.enum(["VES", "USDT"]).default("VES"),
    mode: z.enum(["manual", "margin"]),
    rate: z.union([z.literal(""), decimal(8, "Tasa no válida")]).optional().default(""),
    referenceRate: z.union([z.literal(""), decimal(8, "Referencia no válida")]).optional().default(""),
    referenceSource: z.string().regex(/^[a-z0-9_]*$/).optional().default(""),
    margin: z.union([z.literal(""), decimal(4, "Margen no válido")]).optional().default(""),
    feeId: z.uuid("Selecciona una comisión"),
    notes: z.string().trim().max(300).optional().default(""),
  })
  .superRefine((d, ctx) => {
    if (d.mode === "manual" && d.rate === "") ctx.addIssue({ code: "custom", path: ["rate"], message: "Indica la tasa" });
    if (d.mode === "margin") {
      if (d.referenceRate === "") ctx.addIssue({ code: "custom", path: ["referenceRate"], message: "Indica la referencia" });
      if (d.margin === "") ctx.addIssue({ code: "custom", path: ["margin"], message: "Indica el margen" });
    }
  });

export async function createRateAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("rates.manage");
  const values = formValues(formData);
  const p = rateSchema.safeParse(values);
  if (!p.success) {
    const fieldErrors = zodFieldErrors(p.error.issues);
    return { error: Object.values(fieldErrors)[0] ?? "Revisa los datos.", fieldErrors, values };
  }
  const d = p.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_create_rate", {
    p_currency: d.currency,
    p_rate: d.mode === "manual" ? d.rate : null,
    p_reference_rate: d.referenceRate === "" ? null : d.referenceRate,
    p_reference_source_code: d.referenceSource === "" ? null : d.referenceSource,
    p_margin_percent: d.mode === "margin" ? d.margin : null,
    p_fee_id: d.feeId,
    p_notes: d.notes,
    p_payout_currency: d.payoutCurrency,
  });
  if (error) return { error: rpcErrorMessage(error), values };
  revalidatePath("/admin/tasas");
  return { ok: "Tasa creada en borrador. Revísala y actívala o prográmala desde el historial." };
}

const idSchema = z.uuid();

export async function rateDecisionAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const intent = z.enum(["activate", "schedule", "deactivate"]).parse(formData.get("intent"));
  await requireStaff("rates.activate");
  const id = idSchema.parse(formData.get("rateId"));
  const ack = formData.get("acknowledge") === "on";
  const supabase = await createClient();
  let error;
  if (intent === "activate") {
    ({ error } = await supabase.rpc("admin_activate_rate", { p_rate_id: id, p_acknowledge_deviation: ack }));
  } else if (intent === "schedule") {
    // datetime-local llega en hora de Madrid (la del negocio). Se convierte a instante UTC.
    const local = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).safeParse(formData.get("at"));
    if (!local.success) return { error: "Indica fecha y hora." };
    const at = madridLocalToIso(local.data);
    ({ error } = await supabase.rpc("admin_schedule_rate", { p_rate_id: id, p_at: at, p_acknowledge_deviation: ack }));
  } else {
    const reason = z.string().trim().min(3).max(300).safeParse(formData.get("reason"));
    if (!reason.success) return { error: "Indica el motivo (mínimo 3 caracteres)." };
    ({ error } = await supabase.rpc("admin_deactivate_rate", { p_rate_id: id, p_reason: reason.data }));
  }
  if (error) {
    return { error: rpcErrorMessage(error), data: { needsAck: rpcErrorCode(error) === "DEVIATION" } };
  }
  revalidatePath("/admin/tasas");
  revalidatePath("/admin");
  return { ok: intent === "activate" ? "Tasa activada." : intent === "schedule" ? "Tasa programada." : "Tasa desactivada." };
}
