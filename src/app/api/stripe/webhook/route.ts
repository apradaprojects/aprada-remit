import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { createSystemClient } from "@/lib/supabase/admin";
import { type ChargeDetails, chargeDetails, fromMinorUnits, stripeConfig } from "@/modules/payments/stripe";

/**
 * Webhook de Stripe. Solo acepta eventos con firma válida (STRIPE_WEBHOOK_SECRET).
 * Cada evento se registra una única vez en la base de datos (payment_events): un
 * reenvío de Stripe no vuelve a aplicar el cobro. El estado de la operación lo
 * cambian funciones de la base de datos que solo puede ejecutar el servidor.
 */
const MAX_BODY = 256 * 1024;

export async function POST(request: NextRequest) {
  const cfg = stripeConfig();
  if (!cfg.ok || !cfg.webhookSecret) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "missing_signature" }, { status: 400 });
  const body = await request.text();
  if (body.length > MAX_BODY) return NextResponse.json({ error: "too_large" }, { status: 413 });

  let event: Stripe.Event;
  try {
    event = cfg.stripe.webhooks.constructEvent(body, signature, cfg.webhookSecret);
  } catch {
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }

  const db = createSystemClient();
  let result: { data: unknown; error: { message: string } | null } = { data: "ignored", error: null };
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const s = event.data.object;
      const pi = typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null);
      let details: ChargeDetails = { fee: null, card: null };
      if (pi && s.payment_status === "paid") details = await chargeDetails(cfg.stripe, pi).catch(() => details);
      const fee = details.fee;
      result = await db.rpc("system_card_checkout_completed", {
        p_event_id: event.id,
        p_session_id: s.id,
        p_payment_intent: pi,
        p_amount: fromMinorUnits(s.amount_total ?? 0),
        p_currency: (s.currency ?? "").toUpperCase(),
        p_payment_status: s.payment_status,
        p_livemode: event.livemode,
        p_fee: fee?.fee ?? null,
        p_fee_currency: fee?.currency ?? null,
      });
      // Huella de la tarjeta (envío exprés): vincula identidades que pagan con la misma tarjeta.
      // Solo guardamos la huella que da Stripe, los 4 últimos dígitos y la marca; nunca el número.
      if (!result.error && details.card) {
        const fp = await db.rpc("system_card_fingerprint", {
          p_session_id: s.id,
          p_fingerprint: details.card.fingerprint,
          p_last4: details.card.last4,
          p_brand: details.card.brand,
        });
        if (fp.error) console.error("stripe.webhook.fingerprint", fp.error.message);
      }
      break;
    }
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed":
      result = await db.rpc("system_card_session_closed", {
        p_event_id: event.id,
        p_event_type: event.type,
        p_session_id: event.data.object.id,
        p_livemode: event.livemode,
      });
      break;
    case "charge.dispute.created": {
      const d = event.data.object;
      result = await db.rpc("system_card_dispute", {
        p_event_id: event.id,
        p_payment_intent: typeof d.payment_intent === "string" ? d.payment_intent : (d.payment_intent?.id ?? ""),
        p_amount: fromMinorUnits(d.amount),
        p_currency: d.currency.toUpperCase(),
        p_reason: d.reason,
        p_livemode: event.livemode,
      });
      break;
    }
    case "charge.refunded": {
      const c = event.data.object;
      result = await db.rpc("system_card_refunded", {
        p_event_id: event.id,
        p_payment_intent: typeof c.payment_intent === "string" ? c.payment_intent : (c.payment_intent?.id ?? ""),
        p_amount_refunded: fromMinorUnits(c.amount_refunded),
        p_fully_refunded: c.refunded,
        p_livemode: event.livemode,
      });
      break;
    }
  }
  // Un error de base de datos devuelve 500 para que Stripe reintente más tarde
  if (result.error) return NextResponse.json({ error: "processing_failed" }, { status: 500 });
  return NextResponse.json({ received: true, result: result.data });
}
