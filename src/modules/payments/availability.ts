import "server-only";
import { createSystemClient } from "@/lib/supabase/admin";
import { stripeConfig } from "./stripe";

/** El pago con tarjeta se ofrece solo si Stripe está configurado y hay una cuenta de cobro con tarjeta activa. */
export async function cardPaymentAvailable(currency: "EUR" | "USD" | "CAD"): Promise<boolean> {
  if (!stripeConfig().ok) return false;
  const { count } = await createSystemClient()
    .from("bank_accounts")
    .select("id", { count: "exact", head: true })
    .eq("purpose", "collection")
    .eq("collection_channel", "card")
    .eq("currency", currency)
    .eq("is_active", true);
  return (count ?? 0) > 0;
}
