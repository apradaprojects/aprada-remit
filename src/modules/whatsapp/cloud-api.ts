import { createHmac, timingSafeEqual } from "node:crypto";
import type { BotReply } from "./types";

/**
 * Adaptador de WhatsApp Cloud API (Meta). Se activa solo cuando existen las credenciales
 * de la cuenta de WhatsApp Business de la empresa; sin ellas la app funciona en modo
 * simulador (demo). Nada de esto se ejecuta en el navegador.
 */
export interface CloudConfig {
  accessToken: string;
  phoneNumberId: string;
  appSecret: string;
  verifyToken: string;
  graphVersion: string;
  /** Plantilla aprobada por Meta para avisos fuera de la ventana de 24 h (opcional) */
  statusTemplate: string | null;
  templateLanguage: string;
  /** Número público de la empresa (solo para mostrar el enlace wa.me) */
  businessNumber: string | null;
}

export function cloudConfig(env: NodeJS.ProcessEnv = process.env): CloudConfig | null {
  const accessToken = env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const appSecret = env.WHATSAPP_APP_SECRET?.trim();
  const verifyToken = env.WHATSAPP_VERIFY_TOKEN?.trim();
  if (!accessToken || !phoneNumberId || !appSecret || !verifyToken) return null;
  if (!/^\d{5,20}$/.test(phoneNumberId) || verifyToken.length < 16) return null;
  return {
    accessToken,
    phoneNumberId,
    appSecret,
    verifyToken,
    graphVersion: /^v\d+\.\d+$/.test(env.WHATSAPP_GRAPH_VERSION ?? "") ? env.WHATSAPP_GRAPH_VERSION! : "v23.0",
    statusTemplate: env.WHATSAPP_STATUS_TEMPLATE?.trim() || null,
    templateLanguage: env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || "es",
    businessNumber: env.WHATSAPP_BUSINESS_NUMBER?.replace(/[^\d]/g, "") || null,
  };
}

/** Comprueba la cabecera X-Hub-Signature-256 (HMAC-SHA256 del cuerpo con el secreto de la app). */
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface InboundMessage {
  id: string;
  from: string; // E.164 sin "+"
  timestamp: number;
  text: string;
  optionId?: string;
  unsupported?: string; // tipo no soportado (imagen, audio…)
}

/** Extrae los mensajes entrantes del webhook (ignora estados de entrega y otros eventos). */
export function parseWebhook(payload: unknown): InboundMessage[] {
  const out: InboundMessage[] = [];
  const entries = (payload as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return out;
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const value = (change as { field?: string; value?: { messages?: unknown[] } });
      if (value.field !== "messages" || !Array.isArray(value.value?.messages)) continue;
      for (const raw of value.value.messages) {
        const m = raw as {
          id?: string; from?: string; timestamp?: string; type?: string;
          text?: { body?: string };
          interactive?: { type?: string; button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } };
          button?: { text?: string; payload?: string };
        };
        if (typeof m.id !== "string" || typeof m.from !== "string" || !/^\d{7,15}$/.test(m.from)) continue;
        const base = { id: m.id, from: m.from, timestamp: Number(m.timestamp ?? 0) };
        if (m.type === "text" && typeof m.text?.body === "string") {
          out.push({ ...base, text: m.text.body.slice(0, 1000) });
        } else if (m.type === "interactive") {
          const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
          if (r?.id) out.push({ ...base, text: (r.title ?? "").slice(0, 100), optionId: r.id.slice(0, 100) });
        } else if (m.type === "button" && m.button?.text) {
          out.push({ ...base, text: m.button.text.slice(0, 100), optionId: m.button.payload?.slice(0, 100) });
        } else {
          out.push({ ...base, text: "", unsupported: m.type ?? "unknown" });
        }
      }
    }
  }
  return out;
}

/** Convierte la respuesta del asistente al formato de mensaje de Cloud API. */
export function toCloudPayload(to: string, reply: BotReply): Record<string, unknown> {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
  const body = reply.text.length > 1024 ? null : { text: reply.text };
  if (body && reply.buttons?.length) {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "button",
        body,
        action: { buttons: reply.buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })) },
      },
    };
  }
  if (body && reply.list?.rows.length) {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "list",
        body,
        action: {
          button: reply.list.button.slice(0, 20),
          sections: [{
            title: "Opciones",
            rows: reply.list.rows.slice(0, 10).map((r) => ({
              id: r.id.slice(0, 200), title: r.title.slice(0, 24), ...(r.description ? { description: r.description.slice(0, 72) } : {}),
            })),
          }],
        },
      },
    };
  }
  return { ...base, type: "text", text: { body: reply.text.slice(0, 4096), preview_url: false } };
}

export function toTemplatePayload(to: string, cfg: CloudConfig, params: string[]): Record<string, unknown> {
  return {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: cfg.statusTemplate,
      language: { code: cfg.templateLanguage },
      components: [{ type: "body", parameters: params.map((p) => ({ type: "text", text: p.slice(0, 200) })) }],
    },
  };
}

export async function sendCloudMessage(cfg: CloudConfig, payload: Record<string, unknown>): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
  try {
    const res = await fetch(`https://graph.facebook.com/${cfg.graphVersion}/${cfg.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } };
    if (!res.ok) return { ok: false, error: `${res.status} ${json.error?.code ?? ""} ${json.error?.message ?? ""}`.trim().slice(0, 300) };
    return { ok: true, id: json.messages?.[0]?.id ?? null };
  } catch (e) {
    return { ok: false, error: (e as Error).message.slice(0, 300) };
  }
}
