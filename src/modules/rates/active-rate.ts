import "server-only";
import { createSystemClient } from "@/lib/supabase/admin";
import type { FeeSchedule, SourceCurrency } from "@/lib/money";

export type PayoutCurrency = "VES" | "USDT";

export interface ActiveCommercialRate {
  id: string;
  currency: SourceCurrency;
  payoutCurrency: PayoutCurrency;
  rate: string;
  activatedAt: string;
  fee: FeeSchedule & { id: string };
}

/**
 * Tasa comercial activa para una moneda (o null). Lee con el cliente de sistema
 * y devuelve solo campos publicables: NUNCA margen ni tasa de referencia.
 */
export async function getActiveCommercialRate(
  currency: SourceCurrency,
  payoutCurrency: PayoutCurrency = "VES",
): Promise<ActiveCommercialRate | null> {
  const supabase = createSystemClient();
  const { data, error } = await supabase
    .from("commercial_rates")
    .select("id, source_currency, rate, activated_at, fees!inner(id, fixed_amount, percent, min_fee, max_fee, min_send_amount, max_send_amount)")
    .eq("source_currency", currency)
    .eq("payout_currency", payoutCurrency)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer la tasa activa: ${error.message}`);
  if (!data) return null;
  const fee = data.fees as unknown as {
    id: string;
    fixed_amount: string;
    percent: string;
    min_fee: string;
    max_fee: string | null;
    min_send_amount: string;
    max_send_amount: string;
  };
  return {
    id: data.id,
    currency: data.source_currency as SourceCurrency,
    payoutCurrency,
    rate: String(data.rate),
    activatedAt: data.activated_at as string,
    fee: {
      id: fee.id,
      fixedAmount: String(fee.fixed_amount),
      percent: String(fee.percent),
      minFee: String(fee.min_fee),
      maxFee: fee.max_fee === null ? null : String(fee.max_fee),
      minSendAmount: String(fee.min_send_amount),
      maxSendAmount: String(fee.max_send_amount),
    },
  };
}

export async function getQuoteValiditySeconds(): Promise<number> {
  const supabase = createSystemClient();
  const { data } = await supabase.from("platform_settings").select("value").eq("key", "quote_validity_seconds").maybeSingle();
  const n = Number(data?.value);
  return Number.isFinite(n) && n > 0 ? n : 600;
}
