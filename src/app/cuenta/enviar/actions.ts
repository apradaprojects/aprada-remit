"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/modules/access/guards";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import type { ActionState } from "@/components/form/action-state";

const quoteSchema = z.object({
  currency: z.enum(["EUR", "USD", "CAD"]),
  payoutCurrency: z.enum(["VES", "USDT"]).default("VES"),
  amount: z
    .string()
    .trim()
    .transform((v) => v.replace(",", "."))
    .pipe(z.string().regex(/^\d{1,7}(\.\d{1,2})?$/, "Importe no válido (máximo dos decimales)")),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  beneficiaryId: z.union([z.uuid(), z.literal("")]).optional(),
});

/**
 * Solicita una cotización al motor del servidor. El navegador solo envía moneda e importe:
 * tasa, comisión, recibido y caducidad los calcula y fija la base de datos.
 * La clave de idempotencia evita duplicados por doble clic o reintentos.
 */
export async function createQuoteAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser("/cuenta/enviar");
  const values = Object.fromEntries(formData) as Record<string, string>;
  const parsed = quoteSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: { amount: "Importe no válido (máximo dos decimales)." }, values };
  const { currency, payoutCurrency, amount, idempotencyKey, beneficiaryId } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .rpc("create_quote", {
      p_currency: currency,
      p_send_amount: amount,
      p_idempotency_key: idempotencyKey,
      p_payout_currency: payoutCurrency,
    })
    .select("id")
    .single();
  if (error || !data) return { error: rpcErrorMessage(error), values };
  const qs = beneficiaryId ? `?beneficiario=${beneficiaryId}` : "";
  redirect(`/cuenta/cotizaciones/${(data as { id: string }).id}${qs}`);
}

export async function cancelQuoteAction(formData: FormData) {
  await requireUser("/cuenta/enviar");
  const id = z.uuid().parse(formData.get("quoteId"));
  const supabase = await createClient();
  await supabase.rpc("cancel_my_quote", { p_quote_id: id });
  redirect("/cuenta/enviar");
}
