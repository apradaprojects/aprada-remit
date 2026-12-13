"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { createSystemClient } from "@/lib/supabase/admin";
import { createCheckoutSession, stripeConfig } from "@/modules/payments/stripe";
import { requireUser } from "@/modules/access/guards";
import { rpcErrorCode, rpcErrorMessage } from "@/modules/security/rpc-error";
import type { ActionState } from "@/components/form/action-state";

/**
 * Acepta una cotización vigente y crea la orden. Todo lo económico (tasa, comisión,
 * importe a recibir) viene congelado de la cotización en la BD: el navegador solo
 * envía qué cotización y qué beneficiario. Idempotente: repetir devuelve la misma orden.
 */
export async function confirmOrderAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser("/cuenta/enviar");
  const quoteId = z.uuid().safeParse(formData.get("quoteId"));
  const beneficiaryId = z.uuid().safeParse(formData.get("beneficiaryId"));
  if (!quoteId.success) return { error: "Solicitud no válida." };
  if (!beneficiaryId.success) return { fieldErrors: { beneficiaryId: "Elige el beneficiario." } };
  if (formData.get("accept") !== "on") return { fieldErrors: { accept: "Debes aceptar las condiciones." } };
  const method = z.enum(["bank_transfer", "card"]).safeParse(formData.get("paymentMethod") ?? "bank_transfer");
  if (!method.success) return { fieldErrors: { paymentMethod: "Elige cómo vas a pagar." } };
  if (method.data === "card" && !stripeConfig().ok) {
    return { fieldErrors: { paymentMethod: "El pago con tarjeta no está disponible ahora mismo. Elige transferencia." } };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_order_from_quote", {
    p_quote_id: quoteId.data,
    p_beneficiary_id: beneficiaryId.data,
    p_payment_method: method.data,
  });
  if (error || !data) {
    const code = rpcErrorCode(error);
    return { error: rpcErrorMessage(error), data: code ? { code } : undefined };
  }
  revalidatePath("/cuenta", "layout");
  redirect(`/cuenta/operaciones/${data as string}`);
}

/**
 * Pago con tarjeta: la BD valida que la operación es del cliente, está pendiente de pago
 * y es de tarjeta, y devuelve importe y moneda. El servidor crea la sesión de Stripe
 * Checkout con esos datos (nunca con datos del navegador) y la registra con la clave
 * de sistema. El cliente paga en la página de Stripe: aquí no se tocan datos de tarjeta.
 */
export async function payWithCardAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser("/cuenta/operaciones");
  const id = z.uuid().safeParse(formData.get("orderId"));
  if (!id.success) return { error: "Solicitud no válida." };
  const cfg = stripeConfig();
  if (!cfg.ok) return { error: cfg.reason };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("prepare_card_payment", { p_order_id: id.data });
  if (error || !data) return { error: rpcErrorMessage(error) };
  const p = data as { order_id: string; reference: string; amount: number; currency: "EUR" | "USD" | "CAD"; expires_at: string; open_session_id: string | null };

  let url: string | null = null;
  try {
    if (p.open_session_id) {
      const open = await cfg.stripe.checkout.sessions.retrieve(p.open_session_id);
      if (open.status === "open") url = open.url;
    }
    if (!url) {
      const session = await createCheckoutSession(cfg.stripe, {
        orderId: p.order_id,
        reference: p.reference,
        amount: Number(p.amount).toFixed(2),
        currency: p.currency,
        expiresAt: new Date(p.expires_at),
        userId: user.id,
        email: user.email ?? null,
        siteUrl: publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/$/, ""),
      });
      const reg = await createSystemClient().rpc("system_register_card_session", {
        p_order_id: p.order_id,
        p_session_id: session.id,
        p_amount: Number(p.amount),
        p_currency: (session.currency ?? "").toUpperCase(),
        p_expires_at: new Date(session.expires_at * 1000).toISOString(),
        p_livemode: session.livemode,
        p_user_id: user.id,
      });
      if (reg.error) return { error: rpcErrorMessage(reg.error) };
      url = session.url;
    }
  } catch {
    return { error: "No se pudo conectar con la pasarela de pago. Inténtalo de nuevo en unos minutos." };
  }
  const trusted = url && (/^https:\/\/checkout\.stripe\.com\//.test(url) || (process.env.STRIPE_API_BASE && url.startsWith("http://127.0.0.1")));
  if (!url || !trusted) {
    return { error: "Respuesta inesperada de la pasarela de pago." };
  }
  redirect(url);
}

export async function cancelOrderAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser("/cuenta/operaciones");
  const id = z.uuid().safeParse(formData.get("orderId"));
  if (!id.success) return { error: "Solicitud no válida." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_my_order", { p_order_id: id.data, p_reason: "Cancelada por el cliente" });
  if (error) return { error: rpcErrorMessage(error) };
  // Si había una página de pago con tarjeta abierta, se cierra en Stripe para que no pueda pagarse ya
  const cfg = stripeConfig();
  if (cfg.ok) {
    const { data: open } = await supabase
      .from("card_payments")
      .select("checkout_session_id")
      .eq("order_id", id.data)
      .eq("status", "created");
    await Promise.all((open ?? []).map((c) => cfg.stripe.checkout.sessions.expire(c.checkout_session_id).catch(() => null)));
  }
  revalidatePath("/cuenta", "layout");
  return { ok: "Operación cancelada." };
}

export async function markNotificationsReadAction(formData: FormData): Promise<void> {
  await requireUser("/cuenta/notificaciones");
  const raw = formData.get("id");
  const id = raw ? z.uuid().safeParse(raw) : null;
  if (id && !id.success) return;
  const supabase = await createClient();
  await supabase.rpc("mark_my_notifications_read", { p_id: id?.data ?? null });
  revalidatePath("/cuenta", "layout");
}
