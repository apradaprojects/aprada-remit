import "server-only";
import Stripe from "stripe";

/**
 * Adaptador de Stripe (pago con tarjeta mediante Stripe Checkout).
 *
 *  - Solo funciona con claves de PRUEBA (sk_test_ / rk_test_). Una clave real se rechaza
 *    aquí y, además, la base de datos rechaza cualquier evento en modo real mientras
 *    `card_payments_live_allowed` siga en false.
 *  - Sin STRIPE_SECRET_KEY el pago con tarjeta aparece como "no configurado" (no se inventan claves).
 *  - El importe y la moneda salen siempre de la operación guardada en la base de datos,
 *    nunca del navegador.
 *  - STRIPE_API_BASE (solo fuera de producción y solo hacia localhost) permite probar contra
 *    un simulador local, porque el contenedor de desarrollo no llega a api.stripe.com.
 */
export type StripeConfig =
  | { ok: true; stripe: Stripe; webhookSecret: string | null }
  | { ok: false; reason: string };

let cached: StripeConfig | null = null;

export function stripeConfig(): StripeConfig {
  if (cached) return cached;
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) return (cached = { ok: false, reason: "El pago con tarjeta no está configurado (falta STRIPE_SECRET_KEY)." });
  if (!/^(sk|rk)_test_[A-Za-z0-9]{10,}$/.test(key)) {
    return (cached = { ok: false, reason: "Solo se admiten claves de prueba de Stripe (sk_test_…). Los pagos reales no están habilitados." });
  }
  const webhook = process.env.STRIPE_WEBHOOK_SECRET?.trim() || null;
  const base = process.env.STRIPE_API_BASE?.trim();
  let host: Partial<{ host: string; port: number; protocol: "http" | "https" }> = {};
  if (base && process.env.NEXT_PUBLIC_APP_ENV !== "production") {
    const u = new URL(base);
    if (u.hostname === "127.0.0.1" || u.hostname === "localhost") {
      host = { host: u.hostname, port: Number(u.port || 80), protocol: u.protocol === "https:" ? "https" : "http" };
    }
  }
  cached = {
    ok: true,
    stripe: new Stripe(key, { maxNetworkRetries: 2, timeout: 15_000, appInfo: { name: "APRADA REMIT (demo)" }, ...host }),
    webhookSecret: webhook && /^whsec_[A-Za-z0-9]{16,}$/.test(webhook) ? webhook : null,
  };
  return cached;
}

/** Importe en la unidad mínima (céntimos). EUR y USD tienen dos decimales en Stripe. */
export function toMinorUnits(amount: string | number): number {
  const [int, dec = ""] = String(amount).split(".");
  const cents = Number(int) * 100 + Number((dec + "00").slice(0, 2));
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error("Importe no válido");
  return cents;
}

export function fromMinorUnits(value: number): number {
  return Math.round(value) / 100;
}

export interface CheckoutInput {
  orderId: string;
  reference: string;
  amount: string;
  currency: "EUR" | "USD" | "CAD";
  expiresAt: Date;
  userId: string;
  email: string | null;
  siteUrl: string;
}

export async function createCheckoutSession(stripe: Stripe, i: CheckoutInput) {
  // Stripe exige que la sesión caduque entre 30 minutos y 24 horas
  const expires = Math.floor(i.expiresAt.getTime() / 1000);
  const metadata = { order_id: i.orderId, reference: i.reference, user_id: i.userId };
  return stripe.checkout.sessions.create(
    {
      mode: "payment",
      client_reference_id: i.orderId,
      customer_email: i.email ?? undefined,
      expires_at: expires,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: i.currency.toLowerCase(),
            unit_amount: toMinorUnits(i.amount),
            product_data: { name: `Envío de dinero ${i.reference}` },
          },
        },
      ],
      metadata,
      payment_intent_data: { metadata, description: `APRADA REMIT ${i.reference}` },
      success_url: `${i.siteUrl}/cuenta/operaciones/${i.orderId}?pago=ok`,
      cancel_url: `${i.siteUrl}/cuenta/operaciones/${i.orderId}?pago=cancelado`,
    },
    // Misma operación y misma caducidad = misma sesión aunque se pulse dos veces
    { idempotencyKey: `checkout:${i.orderId}:${expires}` },
  );
}

/** Datos del cargo: comisión real de Stripe (si ya está disponible) y huella de la tarjeta. */
export interface ChargeDetails {
  fee: { fee: number; currency: string } | null;
  card: { fingerprint: string; last4: string | null; brand: string | null } | null;
}

export async function chargeDetails(stripe: Stripe, paymentIntentId: string): Promise<ChargeDetails> {
  const pi = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge.balance_transaction"] });
  const charge = typeof pi.latest_charge === "object" ? pi.latest_charge : null;
  const bt = charge && typeof charge.balance_transaction === "object" ? charge.balance_transaction : null;
  const c = charge?.payment_method_details?.card ?? null;
  return {
    fee: bt ? { fee: fromMinorUnits(bt.fee), currency: bt.currency.toUpperCase() } : null,
    card: c?.fingerprint ? { fingerprint: c.fingerprint, last4: c.last4 ?? null, brand: c.brand ?? null } : null,
  };
}
