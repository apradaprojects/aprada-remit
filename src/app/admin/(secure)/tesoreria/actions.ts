"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { madridLocalToIso } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import { formValues, zodFieldErrors, type ActionState } from "@/components/form/action-state";

/**
 * Tesorería manual (DEMO: son registros, no órdenes bancarias). Toda la validación de
 * importes, monedas, saldo y permisos se repite en la BD; aquí solo se normaliza la entrada.
 * Cada operación genera su asiento contable en la misma transacción.
 */
const money = z
  .string()
  .trim()
  .transform((v) => v.replace(/\s/g, "").replace(",", "."))
  .pipe(z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, "Importe no válido (máx. 2 decimales)"));
const optionalDate = z
  .string()
  .trim()
  .optional()
  .default("")
  .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v), "Fecha no válida");
const text = (min: number, max = 200) => z.string().trim().min(min, `Mínimo ${min} caracteres`).max(max);
const toIso = (v: string) => (v ? madridLocalToIso(v) : null);

async function run(perm: Parameters<typeof requireStaff>[0], fn: () => PromiseLike<{ error: { message?: string; code?: string } | null }>, ok: string, values: Record<string, string>): Promise<ActionState> {
  await requireStaff(perm);
  const { error } = await fn();
  if (error) return { error: rpcErrorMessage(error), values };
  revalidatePath("/admin", "layout");
  return { ok };
}

const accountSchema = z.object({
  name: text(3, 80),
  bankName: text(2, 80),
  country: z.string().trim().regex(/^[A-Za-z]{2}$/, "Código de país de 2 letras"),
  currency: z.enum(["EUR", "USD", "CAD", "VES"]),
  purpose: z.enum(["collection", "payout", "liquidity", "operating"]),
  holderName: z.string().trim().max(120).optional().default(""),
  accountMasked: z.string().trim().max(40).optional().default(""),
  openingBalance: money,
});

export async function createAccountAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const values = formValues(formData);
  const p = accountSchema.safeParse(values);
  if (!p.success) return { fieldErrors: zodFieldErrors(p.error.issues), values };
  const d = p.data;
  const supabase = await createClient();
  return run("treasury.manage", () => supabase.rpc("admin_create_bank_account", {
    p_name: d.name, p_bank_name: d.bankName, p_country: d.country.toUpperCase(), p_currency: d.currency,
    p_purpose: d.purpose, p_holder_name: d.holderName, p_account_masked: d.accountMasked, p_opening_balance: d.openingBalance,
  }), "Cuenta creada.", values);
}

const walletSchema = z.object({
  name: text(3, 80),
  network: z.enum(["TRON", "ETHEREUM"]),
  addressMasked: z.string().trim().min(6, "Mínimo 6 caracteres").max(20, "Máximo 20 caracteres (solo una versión abreviada, p. ej. TXyz…9AbC)"),
  openingBalance: money,
});

export async function createWalletAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const values = formValues(formData);
  const p = walletSchema.safeParse(values);
  if (!p.success) return { fieldErrors: zodFieldErrors(p.error.issues), values };
  const d = p.data;
  const supabase = await createClient();
  return run("treasury.manage", () => supabase.rpc("admin_create_crypto_wallet", {
    p_name: d.name, p_network: d.network, p_address_masked: d.addressMasked, p_opening_balance: d.openingBalance,
  }), "Wallet USDT creada.", values);
}

const cardAccountSchema = z.object({
  name: text(3, 80),
  currency: z.enum(["EUR", "USD", "CAD"]),
  openingBalance: money,
});

export async function createCardAccountAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const values = formValues(formData);
  const p = cardAccountSchema.safeParse(values);
  if (!p.success) return { fieldErrors: zodFieldErrors(p.error.issues), values };
  const d = p.data;
  const supabase = await createClient();
  return run("treasury.manage", () => supabase.rpc("admin_create_card_account", {
    p_name: d.name, p_currency: d.currency, p_opening_balance: d.openingBalance,
  }), "Cuenta de cobros con tarjeta creada.", values);
}

export async function toggleAccountAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const id = z.uuid().safeParse(formData.get("accountId"));
  if (!id.success) return { error: "Solicitud no válida." };
  const supabase = await createClient();
  return run("treasury.manage", () => supabase.rpc("admin_set_bank_account_active", { p_id: id.data, p_active: formData.get("active") === "true" }), "Cuenta actualizada.", {});
}

const movementSchema = z.object({
  accountId: z.uuid("Elige la cuenta"),
  kind: z.enum(["bank_fee", "adjustment_in", "adjustment_out"]),
  amount: money,
  description: text(5),
  externalReference: z.string().trim().max(60).optional().default(""),
  occurredAt: optionalDate,
  orderRef: z.string().trim().toUpperCase().max(40).optional().default(""),
  overrideNote: z.string().trim().max(200).optional().default(""),
});

export async function recordMovementAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const values = formValues(formData);
  const p = movementSchema.safeParse(values);
  if (!p.success) return { fieldErrors: zodFieldErrors(p.error.issues), values };
  const d = p.data;
  const supabase = await createClient();
  let orderId: string | null = null;
  if (d.orderRef) {
    const { data } = await supabase.from("remittance_orders").select("id").eq("reference", d.orderRef).maybeSingle();
    if (!data) return { fieldErrors: { orderRef: "No existe una operación con esa referencia" }, values };
    orderId = data.id;
  }
  const [direction, kind] = d.kind === "bank_fee" ? ["out", "bank_fee"] : d.kind === "adjustment_in" ? ["in", "adjustment"] : ["out", "adjustment"];
  return run("treasury.manage", () => supabase.rpc("admin_record_movement", {
    p_account_id: d.accountId, p_direction: direction, p_kind: kind, p_amount: d.amount, p_description: d.description,
    p_external_reference: d.externalReference || null, p_occurred_at: toIso(d.occurredAt), p_order_id: orderId,
    p_override_note: d.overrideNote || null,
  }), "Movimiento registrado.", values);
}

const purchaseSchema = z.object({
  fromAccount: z.uuid("Elige la cuenta de origen"),
  amountOut: money,
  toAccount: z.uuid("Elige la cuenta VES o la wallet USDT"),
  amountIn: money,
  description: z.string().trim().max(200).optional().default(""),
  externalReference: z.string().trim().max(60).optional().default(""),
  occurredAt: optionalDate,
});

export async function liquidityPurchaseAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const values = formValues(formData);
  const p = purchaseSchema.safeParse(values);
  if (!p.success) return { fieldErrors: zodFieldErrors(p.error.issues), values };
  const d = p.data;
  const supabase = await createClient();
  return run("treasury.manage", () => supabase.rpc("admin_record_liquidity_purchase", {
    p_from_account: d.fromAccount, p_amount_out: d.amountOut, p_to_account: d.toAccount, p_amount_in: d.amountIn,
    p_description: d.description, p_external_reference: d.externalReference || null, p_occurred_at: toIso(d.occurredAt),
  }), "Compra de liquidez registrada.", values);
}

const transferSchema = z.object({
  fromAccount: z.uuid("Elige la cuenta de origen"),
  toAccount: z.uuid("Elige la cuenta de destino"),
  amount: money,
  description: z.string().trim().max(200).optional().default(""),
  externalReference: z.string().trim().max(60).optional().default(""),
  occurredAt: optionalDate,
});

export async function transferAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const values = formValues(formData);
  const p = transferSchema.safeParse(values);
  if (!p.success) return { fieldErrors: zodFieldErrors(p.error.issues), values };
  const d = p.data;
  const supabase = await createClient();
  return run("treasury.manage", () => supabase.rpc("admin_record_transfer", {
    p_from_account: d.fromAccount, p_to_account: d.toAccount, p_amount: d.amount, p_description: d.description,
    p_external_reference: d.externalReference || null, p_occurred_at: toIso(d.occurredAt),
  }), "Traspaso registrado.", values);
}

export async function reverseMovementAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const id = z.uuid().safeParse(formData.get("movementId"));
  const reason = String(formData.get("reason") ?? "").trim();
  if (!id.success) return { error: "Solicitud no válida." };
  if (reason.length < 5) return { error: "Indica el motivo (mínimo 5 caracteres)." };
  const supabase = await createClient();
  return run("ledger.adjust", () => supabase.rpc("admin_reverse_movement", { p_movement_id: id.data, p_reason: reason }), "Movimiento retrocedido.", {});
}

const reconSchema = z.object({
  accountId: z.uuid("Elige la cuenta"),
  statementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida"),
  statementBalance: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s/g, "").replace(",", "."))
    .pipe(z.string().regex(/^-?\d{1,13}(\.\d{1,2})?$/, "Saldo no válido")),
  note: z.string().trim().max(200).optional().default(""),
});

export async function reconciliationAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const values = formValues(formData);
  const p = reconSchema.safeParse(values);
  if (!p.success) return { fieldErrors: zodFieldErrors(p.error.issues), values };
  const d = p.data;
  await requireStaff("treasury.manage");
  const supabase = await createClient();
  const { data, error } = await supabase
    .rpc("admin_record_reconciliation", {
      p_account_id: d.accountId, p_statement_date: d.statementDate, p_statement_balance: d.statementBalance, p_note: d.note || null,
    })
    .single();
  if (error || !data) return { error: rpcErrorMessage(error), values };
  revalidatePath("/admin/tesoreria");
  const r = data as { status: string; difference: string };
  return r.status === "matched"
    ? { ok: "Conciliación correcta: el extracto coincide con el saldo calculado." }
    : { error: `Diferencia de ${r.difference} respecto al saldo calculado. Queda registrada para su revisión.`, data: { mismatch: true } };
}
