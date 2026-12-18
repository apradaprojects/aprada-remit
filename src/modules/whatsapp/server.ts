import "server-only";
import { createHmac, randomBytes, randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { encryptField, decryptField } from "@/lib/crypto";
import type { SourceCurrency } from "@/lib/money";
import { rateLimit } from "@/lib/rate-limit-server";
import { serverEnv } from "@/lib/server-env";
import { createSystemClient } from "@/lib/supabase/admin";
import { describeAccount } from "@/modules/beneficiaries/display";
import type { BeneficiarySnapshot, PaymentInstructions } from "@/modules/orders/display";
import { cardPaymentAvailable } from "@/modules/payments/availability";
import { getActiveCommercialRate } from "@/modules/rates/active-rate";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import { IDLE, respond } from "./bot";
import { cloudConfig, sendCloudMessage, toCloudPayload, toTemplatePayload } from "./cloud-api";
import { LINK_CODE_ALPHABET } from "./parse";
import type { BotPort, BotReply, BotState, LinkedClient, OrderView } from "./types";

export type Transport = "simulator" | "cloud";

/** Remitente: un número real (Cloud API) o el móvil virtual del simulador, ligado a la sesión web. */
export type Sender = { transport: "cloud"; phone: string } | { transport: "simulator"; userId: string };

const SESSION_TTL_MS = 15 * 60 * 1000;

function hmac(value: string): string {
  return createHmac("sha256", serverEnv().FIELD_HASH_KEY).update(value).digest("hex");
}

export function senderKey(s: Sender) {
  const raw = s.transport === "cloud" ? `wa:${s.phone.replace(/[^\d]/g, "")}` : `wa-sim:${s.userId}`;
  return {
    raw,
    hash: hmac(raw),
    last4: s.transport === "cloud" ? s.phone.replace(/[^\d]/g, "").slice(-4) : "SIM",
  };
}

export function linkCodeHash(code: string): string {
  return hmac(`wa-link:${code.replace(/-/g, "").toUpperCase()}`);
}

/** Código de 8 caracteres (≈40 bits) para vincular el número; se muestra como ABCD-EFGH. */
export function newLinkCode(): string {
  let c = "";
  for (let i = 0; i < 8; i++) c += LINK_CODE_ALPHABET[randomInt(LINK_CODE_ALPHABET.length)];
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

export function whatsappMode(): "cloud" | "simulator" {
  return cloudConfig() ? "cloud" : "simulator";
}

const currencyFor = (country: string | null): SourceCurrency => (country === "CA" ? "CAD" : country === "US" ? "USD" : "EUR");

async function loadClient(db: SupabaseClient, phoneHash: string): Promise<LinkedClient | null> {
  const { data: link } = await db.from("whatsapp_links").select("user_id").eq("phone_hash", phoneHash).maybeSingle();
  if (!link) return null;
  const [{ data: user }, { data: profile }] = await Promise.all([
    db.from("users").select("status, kyc_status, account_type").eq("id", link.user_id).single(),
    db.from("user_profiles").select("first_name, country_of_residence").eq("user_id", link.user_id).maybeSingle(),
  ]);
  if (!user || user.status !== "active" || user.account_type !== "client") return null;
  return {
    userId: link.user_id,
    firstName: profile?.first_name ?? "",
    kycApproved: user.kyc_status === "approved",
    defaultCurrency: currencyFor(profile?.country_of_residence ?? null),
  };
}

const ORDER_COLUMNS =
  "id, reference, status, source_currency, payout_currency, send_amount, receive_amount, beneficiary_snapshot, payment_method, payment_due_at, payment_instructions, created_at";

type OrderRow = {
  id: string; reference: string; status: string; source_currency: SourceCurrency; payout_currency: "VES" | "USDT";
  send_amount: string; receive_amount: string; beneficiary_snapshot: BeneficiarySnapshot; payment_method: string;
  payment_due_at: string | null; payment_instructions: PaymentInstructions | null; created_at: string;
};

function toOrderView(o: OrderRow): OrderView {
  const s = o.beneficiary_snapshot;
  return {
    id: o.id,
    reference: o.reference,
    status: o.status,
    currency: o.source_currency,
    payout: o.payout_currency,
    sendAmount: String(o.send_amount),
    receiveAmount: String(o.receive_amount),
    beneficiaryName: `${s.first_name} ${s.last_name}`,
    paymentMethod: o.payment_method === "card" ? "card" : "bank_transfer",
    paymentDueAt: o.payment_due_at,
    instructions: o.payment_instructions
      ? {
          bank: o.payment_instructions.bank,
          holder: o.payment_instructions.holder,
          amount: o.payment_instructions.amount,
          currency: o.payment_instructions.currency,
          concept: o.payment_instructions.concept,
          details: o.payment_instructions.details,
        }
      : null,
    createdAt: o.created_at,
  };
}

/**
 * Puerto real del asistente. Las lecturas usan el cliente de sistema SIEMPRE filtradas
 * por el usuario vinculado al número; las escrituras pasan por system_whatsapp_act,
 * que ejecuta las mismas funciones que la web con la identidad del cliente.
 */
function buildPort(db: SupabaseClient, sender: Sender, phoneHash: string, client: LinkedClient | null, handoffOpen: boolean): BotPort {
  const act = async (action: string, args: Record<string, unknown>) =>
    db.rpc("system_whatsapp_act", { p_phone_hash: phoneHash, p_action: action, p_args: args });
  const uid = client?.userId;

  const orderById = async (id: string) => {
    const { data } = await db.from("remittance_orders").select(ORDER_COLUMNS).eq("id", id).eq("user_id", uid!).maybeSingle();
    return data ? toOrderView(data as unknown as OrderRow) : null;
  };

  return {
    siteUrl: publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/$/, ""),
    client,
    handoffOpen,
    async openHandoff(reason) {
      const key = senderKey(sender);
      const { error } = await db.from("whatsapp_handoffs").insert({
        phone_hash: phoneHash, phone_last4: key.last4, user_id: uid ?? null, reason: reason || null,
        phone_enc: encryptField(key.raw, serverEnv().FIELD_ENCRYPTION_KEY), transport: sender.transport,
      });
      if (error && error.code !== "23505") throw new Error(error.message);
    },
    async closeHandoff() {
      await db.from("whatsapp_handoffs").update({ status: "closed", closed_at: new Date().toISOString() })
        .eq("phone_hash", phoneHash).eq("status", "open");
    },
    async link(code) {
      const rl = await rateLimit("whatsapp_link", phoneHash, 5, 15 * 60);
      if (!rl.allowed) return { ok: false, error: "Demasiados intentos. Espera 15 minutos y genera un código nuevo." };
      const key = senderKey(sender);
      const { data, error } = await db.rpc("system_whatsapp_link", {
        p_code_hash: linkCodeHash(code),
        p_phone_hash: phoneHash,
        p_phone_enc: encryptField(key.raw, serverEnv().FIELD_ENCRYPTION_KEY),
        p_phone_last4: key.last4,
        p_is_simulator: sender.transport === "simulator",
        p_expected_user: sender.transport === "simulator" ? sender.userId : null,
      });
      if (error) return { ok: false, error: "No se pudo vincular ahora. Inténtalo de nuevo en unos minutos." };
      const r = data as { ok: boolean; reason?: string; first_name?: string };
      if (r.ok) return { ok: true, value: { firstName: r.first_name ?? "" } };
      const msg =
        r.reason === "phone_in_use"
          ? "Este número ya está vinculado a otra cuenta YUYO. Desvincúlalo desde esa cuenta primero."
          : r.reason === "inactive"
          ? "Tu cuenta no está activa. Contacta con soporte."
          : "Código no válido o caducado. Genera uno nuevo en tu cuenta (dura 10 minutos).";
      return { ok: false, error: msg };
    },
    async activeRates(currency) {
      const out = [];
      for (const payout of ["VES", "USDT"] as const) {
        const r = await getActiveCommercialRate(currency, payout);
        if (r) out.push({ payout, rate: r.rate, min: String(r.fee.minSendAmount), max: String(r.fee.maxSendAmount) });
      }
      return out;
    },
    async beneficiaries() {
      if (!uid) return [];
      const { data } = await db
        .from("beneficiaries")
        .select("id, first_name, last_name, beneficiary_accounts(payout_method, bank_code, account_type, account_last4, pago_movil_phone, crypto_network, wallet_address_hint, is_current, ve_banks(name))")
        .eq("user_id", uid)
        .eq("is_archived", false)
        .order("created_at", { ascending: false });
      type Acc = Parameters<typeof describeAccount>[0] & { is_current: boolean; ve_banks: { name: string } | null };
      return (data ?? []).flatMap((b) => {
        const acc = (b.beneficiary_accounts as unknown as Acc[]).find((a) => a.is_current);
        if (!acc) return [];
        return [{
          id: b.id,
          name: `${b.first_name} ${b.last_name}`,
          account: describeAccount(acc, acc.ve_banks?.name),
          payout: acc.payout_method === "crypto_wallet" ? ("USDT" as const) : ("VES" as const),
        }];
      });
    },
    async createQuote(currency, amount, payout) {
      const { data, error } = await act("quote", {
        currency, amount, payout, idempotency_key: `wa_${randomBytes(18).toString("base64url")}`,
      });
      if (error || !data) return { ok: false, error: rpcErrorMessage(error) };
      const q = data as { id: string; source_currency: SourceCurrency; payout_currency: "VES" | "USDT"; send_amount: number; fee_amount: number; rate_applied: number; receive_amount: number; expires_at: string };
      return {
        ok: true,
        value: {
          id: q.id, currency: q.source_currency, payout: q.payout_currency, sendAmount: String(q.send_amount),
          feeAmount: String(q.fee_amount), rate: String(q.rate_applied), receiveAmount: String(q.receive_amount), expiresAt: q.expires_at,
        },
      };
    },
    async cancelQuote(quoteId) {
      await act("cancel_quote", { quote_id: quoteId });
    },
    async createOrder(quoteId, beneficiaryId, method) {
      const { data, error } = await act("order", { quote_id: quoteId, beneficiary_id: beneficiaryId, payment_method: method });
      if (error || !data) return { ok: false, error: rpcErrorMessage(error) };
      const o = await orderById(data as string);
      return o ? { ok: true, value: o } : { ok: false, error: "Operación creada. Consulta el detalle en la web." };
    },
    cardAvailable: (currency) => cardPaymentAvailable(currency).catch(() => false),
    async recentOrders() {
      if (!uid) return [];
      const { data } = await db.from("remittance_orders").select(ORDER_COLUMNS).eq("user_id", uid).order("created_at", { ascending: false }).limit(5);
      return (data ?? []).map((o) => toOrderView(o as unknown as OrderRow));
    },
    async orderByReference(reference) {
      if (!uid) return null;
      const { data } = await db.from("remittance_orders").select(ORDER_COLUMNS).eq("user_id", uid).eq("reference", reference).maybeSingle();
      return data ? toOrderView(data as unknown as OrderRow) : null;
    },
  };
}

async function loadState(db: SupabaseClient, phoneHash: string): Promise<BotState> {
  const { data } = await db.from("whatsapp_sessions").select("state, updated_at").eq("phone_hash", phoneHash).maybeSingle();
  if (!data || Date.now() - new Date(data.updated_at).getTime() > SESSION_TTL_MS) return IDLE;
  const s = data.state as BotState;
  return s && typeof s === "object" && "step" in s ? s : IDLE;
}

async function saveState(db: SupabaseClient, phoneHash: string, state: BotState) {
  await db.from("whatsapp_sessions").upsert({ phone_hash: phoneHash, state, updated_at: new Date().toISOString() });
}

async function deliver(db: SupabaseClient, sender: Sender, phoneHash: string, last4: string, userId: string | null, replies: BotReply[], kind: "chat" | "notification") {
  const cfg = sender.transport === "cloud" ? cloudConfig() : null;
  for (const reply of replies) {
    let delivery: "ok" | "failed" | "skipped" = "ok";
    let error: string | null = null;
    let providerId: string | null = null;
    if (sender.transport === "cloud") {
      if (!cfg) {
        delivery = "skipped";
        error = "WhatsApp Cloud API sin configurar";
      } else {
        const r = await sendCloudMessage(cfg, toCloudPayload(sender.phone.replace(/[^\d]/g, ""), reply));
        if (r.ok) providerId = r.id;
        else {
          delivery = "failed";
          error = r.error;
        }
      }
    }
    await db.from("whatsapp_messages").insert({
      phone_hash: phoneHash, phone_last4: last4, user_id: userId, direction: "out", transport: sender.transport, kind,
      body: reply.text.slice(0, 4096), options: reply.buttons || reply.list ? { buttons: reply.buttons, list: reply.list } : null,
      provider_message_id: providerId, delivery, error,
    });
  }
}

/**
 * Procesa un mensaje entrante (del webhook de Meta o del simulador): límite de
 * frecuencia, deduplicado, registro, asistente y entrega de las respuestas.
 */
export async function processInbound(sender: Sender, input: { text: string; optionId?: string; providerMessageId?: string; unsupported?: string }) {
  const db = createSystemClient();
  const key = senderKey(sender);

  const client = await loadClient(db, key.hash);
  const { error: dup } = await db.from("whatsapp_messages").insert({
    phone_hash: key.hash, phone_last4: key.last4, user_id: client?.userId ?? null, direction: "in", transport: sender.transport,
    body: (input.unsupported ? `[${input.unsupported}]` : input.text).slice(0, 4096) || "—",
    options: input.optionId ? { optionId: input.optionId } : null, provider_message_id: input.providerMessageId ?? null,
  });
  if (dup) {
    // Meta reintenta los webhooks: el mismo id de mensaje solo se procesa una vez
    if (dup.code === "23505") return { duplicate: true as const };
    throw new Error(dup.message);
  }

  const rl = await rateLimit("whatsapp", key.hash, 30, 60);
  if (!rl.allowed) return { rateLimited: true as const };
  if (client) await db.from("whatsapp_links").update({ last_inbound_at: new Date().toISOString() }).eq("user_id", client.userId);

  let replies: BotReply[];
  let state: BotState;
  if (input.unsupported) {
    replies = [{ text: "Por ahora solo entiendo mensajes de texto 🙂 Para subir un justificante usa el enlace de tu operación en la web. Escribe *MENU* para ver las opciones." }];
    state = await loadState(db, key.hash);
  } else {
    const { count } = await db.from("whatsapp_handoffs").select("id", { count: "exact", head: true })
      .eq("phone_hash", key.hash).eq("status", "open");
    const port = buildPort(db, sender, key.hash, client, (count ?? 0) > 0);
    ({ replies, state } = await respond({ text: input.text, optionId: input.optionId }, await loadState(db, key.hash), port));
  }
  await saveState(db, key.hash, state);
  const linkedNow = client ?? (await loadClient(db, key.hash));
  await deliver(db, sender, key.hash, key.last4, linkedNow?.userId ?? null, replies, "chat");
  return { ok: true as const };
}

/**
 * Envía por WhatsApp los avisos de estado pendientes (los encola un trigger al crear la
 * notificación). En el simulador quedan en el chat; con Cloud API se envían dentro de la
 * ventana de 24 h o con la plantilla aprobada fuera de ella.
 */
export async function drainWhatsappOutbox(db: SupabaseClient = createSystemClient(), onlyUser?: string) {
  let q = db.from("whatsapp_outbox").select("notification_id, user_id").is("processed_at", null).order("created_at").limit(50);
  if (onlyUser) q = q.eq("user_id", onlyUser);
  const { data: pending } = await q;
  let sent = 0;
  for (const item of pending ?? []) {
    // Reclamar el aviso (evita duplicados si dos procesos coinciden)
    const { data: claimed } = await db
      .from("whatsapp_outbox").update({ processed_at: new Date().toISOString(), result: "processing" })
      .eq("notification_id", item.notification_id).is("processed_at", null).select("notification_id");
    if (!claimed?.length) continue;
    const [{ data: n }, { data: link }] = await Promise.all([
      db.from("notifications").select("title, body, order_id").eq("id", item.notification_id).single(),
      db.from("whatsapp_links").select("phone_hash, phone_enc, phone_last4, is_simulator, last_inbound_at, notify_status").eq("user_id", item.user_id).maybeSingle(),
    ]);
    let result = "ok";
    if (!n || !link || !link.notify_status) result = "sin vínculo";
    else {
      const site = publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
      const reply: BotReply = {
        text: `🔔 *${n.title}*\n${n.body}${n.order_id ? `\n\nDetalle: ${site}/cuenta/operaciones/${n.order_id}` : ""}`,
        buttons: [{ id: "menu_orders", title: "Mis operaciones" }],
      };
      if (link.is_simulator) {
        await db.from("whatsapp_messages").insert({
          phone_hash: link.phone_hash, phone_last4: link.phone_last4, user_id: item.user_id, direction: "out",
          transport: "simulator", kind: "notification", body: reply.text, options: { buttons: reply.buttons },
        });
      } else {
        const cfg = cloudConfig();
        const phone = decryptField(link.phone_enc, serverEnv().FIELD_ENCRYPTION_KEY).replace(/^WA:/i, "").replace(/[^\d]/g, "");
        const inWindow = link.last_inbound_at && Date.now() - new Date(link.last_inbound_at).getTime() < 23.5 * 3600 * 1000;
        let r: Awaited<ReturnType<typeof sendCloudMessage>> | null = null;
        if (!cfg) result = "Cloud API sin configurar";
        else if (inWindow) r = await sendCloudMessage(cfg, toCloudPayload(phone, reply));
        else if (cfg.statusTemplate) r = await sendCloudMessage(cfg, toTemplatePayload(phone, cfg, [n.title, n.body]));
        else result = "fuera de la ventana de 24 h y sin plantilla aprobada";
        if (r && !r.ok) result = r.error;
        await db.from("whatsapp_messages").insert({
          phone_hash: link.phone_hash, phone_last4: link.phone_last4, user_id: item.user_id, direction: "out", transport: "cloud",
          kind: "notification", body: reply.text, delivery: r?.ok ? "ok" : r ? "failed" : "skipped", error: r?.ok ? null : result,
          provider_message_id: r?.ok ? r.id : null,
        });
      }
    }
    if (result === "ok") sent++;
    await db.from("whatsapp_outbox").update({ result: result.slice(0, 300) }).eq("notification_id", item.notification_id);
  }
  return { pending: pending?.length ?? 0, sent };
}

/** Entrega por Cloud API una respuesta del equipo ya registrada por admin_whatsapp_reply. */
export async function deliverAgentReply(messageId: number) {
  const db = createSystemClient();
  const { data: m } = await db.from("whatsapp_messages").select("phone_hash, body, transport").eq("id", messageId).single();
  if (!m || m.transport !== "cloud") return;
  const { data: link } = await db.from("whatsapp_handoffs").select("phone_enc").eq("phone_hash", m.phone_hash)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const cfg = cloudConfig();
  if (!cfg || !link) {
    await db.from("whatsapp_messages").update({ delivery: "skipped", error: cfg ? "conversación no encontrada" : "Cloud API sin configurar" }).eq("id", messageId);
    return;
  }
  const phone = decryptField(link.phone_enc, serverEnv().FIELD_ENCRYPTION_KEY).replace(/[^\d]/g, "");
  const r = await sendCloudMessage(cfg, toCloudPayload(phone, { text: m.body }));
  await db.from("whatsapp_messages")
    .update(r.ok ? { delivery: "ok", provider_message_id: r.id } : { delivery: "failed", error: r.error })
    .eq("id", messageId);
}

/** Mensajes del chat del simulador de un cliente (solo su móvil virtual). */
export async function simulatorMessages(userId: string, limit = 80) {
  const key = senderKey({ transport: "simulator", userId });
  const { data } = await createSystemClient()
    .from("whatsapp_messages")
    .select("id, direction, kind, body, options, created_at")
    .eq("phone_hash", key.hash)
    .order("id", { ascending: false })
    .limit(limit);
  return (data ?? []).reverse().map((m) => ({
    id: m.id as number,
    direction: m.direction as "in" | "out",
    kind: m.kind as "chat" | "notification",
    body: m.body as string,
    options: (m.options ?? null) as { buttons?: BotReply["buttons"]; list?: BotReply["list"]; optionId?: string } | null,
    createdAt: m.created_at as string,
  }));
}

export async function clearSimulator(userId: string) {
  const db = createSystemClient();
  const key = senderKey({ transport: "simulator", userId });
  await db.from("whatsapp_sessions").delete().eq("phone_hash", key.hash);
  await db.from("whatsapp_messages").delete().eq("phone_hash", key.hash);
}
