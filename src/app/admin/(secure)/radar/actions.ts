"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { formValues, zodFieldErrors, type ActionState } from "@/components/form/action-state";
import { createSystemClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { runRadar } from "@/modules/radar/runner";
import { rpcErrorMessage } from "@/modules/security/rpc-error";

const refresh = () => revalidatePath("/admin/radar", "layout");

export async function refreshRadarAction(): Promise<ActionState> {
  await requireStaff("radar.manage");
  const supabase = await createClient();
  const { data: recent } = await supabase.from("radar_markets").select("id")
    .gt("last_attempt_at", new Date(Date.now() - 60_000).toISOString()).limit(1);
  if (recent?.length) return { error: "Se consultó hace menos de un minuto. Espera para no saturar a Binance." };
  // Se registra quién lo pidió con su sesión; la escritura de datos de mercado es del sistema
  const { error } = await supabase.rpc("admin_radar_log_refresh");
  if (error) return { error: rpcErrorMessage(error) };
  try {
    const results = await runRadar(createSystemClient(), { force: true });
    refresh();
    const failed = results.filter((r) => !r.ok);
    if (failed.length) return { error: `${failed.length} de ${results.length} consultas fallaron: ${failed[0].error}` };
    return { ok: `${results.length} mercados actualizados.` };
  } catch {
    return { error: "No se pudo actualizar el radar." };
  }
}

export async function decideProposalAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("rates.manage");
  const p = z.object({
    id: z.uuid(),
    intent: z.enum(["approve", "reject"]),
    feeId: z.union([z.literal(""), z.uuid()]).default(""),
    note: z.string().trim().max(200).default(""),
  }).safeParse(formValues(formData));
  if (!p.success) return { error: "Revisa los datos." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_radar_decide_proposal", {
    p_id: p.data.id, p_approve: p.data.intent === "approve", p_fee_id: p.data.feeId || null, p_note: p.data.note,
  });
  if (error) return { error: rpcErrorMessage(error) };
  refresh();
  revalidatePath("/admin/tasas");
  if (p.data.intent === "reject") return { ok: "Propuesta rechazada." };
  return { ok: data ? "Borrador creado. Actívalo en Tasas YUYO." : "Propuesta aprobada." };
}

export async function ackAlertAction(formData: FormData): Promise<void> {
  await requireStaff("radar.manage");
  const id = z.coerce.number().int().positive().parse(formData.get("id"));
  const supabase = await createClient();
  await supabase.rpc("admin_radar_ack_alert", { p_id: id });
  refresh();
}

const dec = (msg = "Número no válido") =>
  z.string().trim().transform((v) => v.replace(",", ".")).pipe(z.string().regex(/^-?\d{1,12}(\.\d{1,8})?$/, msg));
const optionalDec = z.union([z.literal(""), dec()]).default("");
const int = (min: number, max: number) => z.coerce.number().int().min(min, `Mínimo ${min}`).max(max, `Máximo ${max}`);
const percent = z.coerce.number().min(0).max(100, "Máximo 100");

const marketSchema = z.object({
  id: z.string().regex(/^\d*$/).default(""),
  asset: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/, "Activo no válido").default("USDT"),
  fiat: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Código de 3 letras").default("VES"),
  trade_type: z.enum(["BUY", "SELL"]).default("BUY"),
  payment_method: z.string().trim().regex(/^[A-Za-z0-9 _.-]{0,60}$/, "Identificador no válido").default(""),
  country_label: z.string().trim().max(60).default(""),
  min_month_orders: int(0, 100000),
  min_finish_rate: percent,
  min_positive_rate: percent,
  refresh_minutes: int(5, 1440),
  stale_after_minutes: int(10, 2880),
});

export async function saveMarketAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("radar.manage");
  const values = formValues(formData);
  const p = marketSchema.safeParse(values);
  if (!p.success) return { error: "Revisa los campos marcados.", fieldErrors: zodFieldErrors(p.error.issues), values };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_radar_save_market", {
    p: {
      ...p.data,
      min_finish_rate: p.data.min_finish_rate / 100,
      min_positive_rate: p.data.min_positive_rate / 100,
      merchants_only: formData.get("merchants_only") === "on",
      is_enabled: formData.get("is_enabled") === "on",
      id: p.data.id || null,
    },
  });
  if (error) return { error: error.code === "23505" ? "Ese mercado ya existe." : rpcErrorMessage(error), values };
  refresh();
  return { ok: "Mercado guardado." };
}

const ruleSchema = z.object({
  id: z.union([z.literal(""), z.uuid()]).default(""),
  name: z.string().trim().min(3, "Mínimo 3 caracteres").max(80),
  kind: z.enum(["corridor", "usdt_sell", "usdt_buy"]),
  market_id: z.coerce.number().int().positive("Elige un mercado"),
  source_market_id: z.string().regex(/^\d*$/).default(""),
  metric: z.enum(["best", "median", "average"]),
  top_n: int(1, 20),
  margin_percent: dec(),
  fixed_margin: dec(),
  adjustment: dec(),
  rounding_step: dec(),
  rounding_mode: z.enum(["house", "nearest"]),
  min_price: optionalDec,
  max_price: optionalDec,
  mode: z.enum(["automatic", "semiautomatic", "manual"]),
  manual_price: optionalDec,
});

export async function saveRuleAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("radar.manage");
  await requireStaff("rates.manage");
  const values = formValues(formData);
  const p = ruleSchema.safeParse(values);
  if (!p.success) return { error: "Revisa los campos marcados.", fieldErrors: zodFieldErrors(p.error.issues), values };
  if (p.data.mode === "manual" && !p.data.manual_price) return { error: "El modo manual necesita un precio.", values };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_radar_save_rule", {
    p: { ...p.data, is_enabled: formData.get("is_enabled") === "on" },
  });
  if (error) return { error: error.code === "23514" ? "Algún valor está fuera de rango." : rpcErrorMessage(error), values };
  refresh();
  return { ok: "Regla guardada. La propuesta se recalcula en la próxima actualización." };
}

export async function saveThresholdsAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("radar.manage");
  const values = formValues(formData);
  const p = z.object({ price: dec(), dispersion: dec(), gap: dec() }).safeParse(values);
  if (!p.success) return { error: "Revisa los valores.", values };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_radar_set_thresholds", {
    p_price: p.data.price, p_dispersion: p.data.dispersion, p_gap: p.data.gap,
  });
  if (error) return { error: rpcErrorMessage(error), values };
  refresh();
  return { ok: "Umbrales guardados." };
}
