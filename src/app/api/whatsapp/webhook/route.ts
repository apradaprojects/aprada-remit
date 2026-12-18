import { timingSafeEqual } from "node:crypto";
import { after, NextResponse, type NextRequest } from "next/server";
import { cloudConfig, parseWebhook, verifySignature } from "@/modules/whatsapp/cloud-api";
import { processInbound } from "@/modules/whatsapp/server";

/**
 * Webhook de WhatsApp Cloud API (Meta).
 *  GET  → verificación del endpoint al configurarlo en Meta (hub.verify_token).
 *  POST → mensajes entrantes. Solo se aceptan con firma X-Hub-Signature-256 válida
 *         (secreto de la app). Se responde 200 enseguida y se procesa después:
 *         Meta reintenta si tarda, y cada mensaje se procesa una sola vez (id único).
 * Sin credenciales configuradas, el endpoint no existe (404): la demo usa el simulador.
 */
const MAX_BODY = 512 * 1024;

export const maxDuration = 60;

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function GET(request: NextRequest) {
  const cfg = cloudConfig();
  if (!cfg) return NextResponse.json({ error: "not_configured" }, { status: 404 });
  const p = request.nextUrl.searchParams;
  const token = p.get("hub.verify_token") ?? "";
  const challenge = p.get("hub.challenge") ?? "";
  if (p.get("hub.mode") === "subscribe" && same(token, cfg.verifyToken) && /^[A-Za-z0-9_-]{1,128}$/.test(challenge)) {
    return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return NextResponse.json({ error: "forbidden" }, { status: 403 });
}

export async function POST(request: NextRequest) {
  const cfg = cloudConfig();
  if (!cfg) return NextResponse.json({ error: "not_configured" }, { status: 404 });
  const body = await request.text();
  if (body.length > MAX_BODY) return NextResponse.json({ error: "too_large" }, { status: 413 });
  if (!verifySignature(body, request.headers.get("x-hub-signature-256"), cfg.appSecret)) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const messages = parseWebhook(payload);
  after(async () => {
    for (const m of messages) {
      // Mensajes de más de 10 minutos (reintentos tardíos): no se responden
      if (m.timestamp && Date.now() / 1000 - m.timestamp > 600) continue;
      await processInbound(
        { transport: "cloud", phone: m.from },
        { text: m.text, optionId: m.optionId, providerMessageId: m.id, unsupported: m.unsupported },
      ).catch((e: Error) => console.error("whatsapp_inbound", e.message));
    }
  });
  return NextResponse.json({ ok: true });
}
