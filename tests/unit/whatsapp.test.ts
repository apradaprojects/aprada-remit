import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { IDLE, respond } from "@/modules/whatsapp/bot";
import { parseWebhook, toCloudPayload, verifySignature, cloudConfig } from "@/modules/whatsapp/cloud-api";
import { normalizePhone, parseAmount, parseLinkCommand, parseOrderReference } from "@/modules/whatsapp/parse";
import type { BotPort, BotState, OrderView } from "@/modules/whatsapp/types";

const order: OrderView = {
  id: "11111111-1111-4111-8111-111111111111",
  reference: "YU-261218-ABC123",
  status: "pending_payment",
  currency: "EUR",
  payout: "VES",
  sendAmount: "100",
  receiveAmount: "106000",
  beneficiaryName: "María Pérez",
  paymentMethod: "bank_transfer",
  paymentDueAt: "2026-12-18T18:00:00Z",
  instructions: { bank: "Banco Demo", holder: "Yuyo App, S.L.", amount: 100, currency: "EUR", concept: "YU-261218-ABC123", details: { iban: "ES00 0000" } },
  createdAt: "2026-12-18T16:00:00Z",
};

function fakePort(over: Partial<BotPort> = {}) {
  const calls: string[] = [];
  const port: BotPort = {
    siteUrl: "https://demo.test",
    client: { userId: "u1", firstName: "Ana", kycApproved: true, defaultCurrency: "EUR" },
    handoffOpen: false,
    openHandoff: async (r) => void calls.push(`handoff:${r}`),
    closeHandoff: async () => void calls.push("close"),
    link: async (code) => (code === "ABCDEFGH" ? { ok: true, value: { firstName: "Ana" } } : { ok: false, error: "Código no válido" }),
    activeRates: async (c) => (c === "EUR" ? [{ payout: "VES", rate: "1098", min: "10", max: "3000" }] : []),
    beneficiaries: async () => [
      { id: "b1", name: "María Pérez", account: "Pago Móvil · Banesco", payout: "VES" },
      { id: "b2", name: "Luis Gil", account: "Wallet USDT", payout: "USDT" },
    ],
    createQuote: async (currency, amount, payout) => {
      calls.push(`quote:${currency}:${amount}:${payout}`);
      return { ok: true, value: { id: "q1", currency, payout, sendAmount: amount, feeAmount: "2.5", rate: "1098", receiveAmount: "107055", expiresAt: "2026-12-18T16:10:00Z" } };
    },
    cancelQuote: async (id) => void calls.push(`cancelq:${id}`),
    createOrder: async (q, b, m) => {
      calls.push(`order:${q}:${b}:${m}`);
      return { ok: true, value: { ...order, paymentMethod: m } };
    },
    cardAvailable: async () => false,
    recentOrders: async () => [order],
    orderByReference: async (r) => (r === order.reference ? order : null),
    ...over,
  };
  return { port, calls };
}

async function chat(port: BotPort, messages: (string | { text: string; optionId: string })[]) {
  let state: BotState = IDLE;
  let last;
  for (const m of messages) {
    last = await respond(typeof m === "string" ? { text: m } : m, state, port);
    state = last.state;
  }
  return { ...last!, state };
}

describe("whatsapp · lectura de mensajes", () => {
  it("importes en formatos habituales", () => {
    expect(parseAmount("100")).toEqual({ amount: "100", currency: undefined });
    expect(parseAmount("100,50 €")).toEqual({ amount: "100.50", currency: "EUR" });
    expect(parseAmount("1.000")).toEqual({ amount: "1000", currency: undefined });
    expect(parseAmount("1.250,75 eur")).toEqual({ amount: "1250.75", currency: "EUR" });
    expect(parseAmount("$200")).toEqual({ amount: "200", currency: "USD" });
    expect(parseAmount("enviar 150 dolares")).toEqual({ amount: "150", currency: "USD" });
    expect(parseAmount("300 cad")).toEqual({ amount: "300", currency: "CAD" });
    expect(parseAmount("hola")).toBeNull();
    expect(parseAmount("0")).toBeNull();
    expect(parseAmount("12345678")).toBeNull();
  });
  it("código de vinculación y referencias", () => {
    expect(parseLinkCommand("VINCULAR ABCD-EFGH")).toBe("ABCDEFGH");
    expect(parseLinkCommand("vincular abcdefgh")).toBe("ABCDEFGH");
    expect(parseLinkCommand("VINCULAR ABCD-EFG0")).toBeNull(); // 0 no está en el alfabeto
    expect(parseOrderReference("¿cómo va yu-261218-abc123?")).toBe("YU-261218-ABC123");
    expect(normalizePhone("+34 600 11 22 33")).toBe("+34600112233");
  });
});

describe("whatsapp · asistente", () => {
  it("sin vincular: pide vincular y enseña la tasa", async () => {
    const { port } = fakePort({ client: null });
    const hi = await chat(port, ["Hola"]);
    expect(hi.replies[0].text).toContain("VINCULAR");
    expect(hi.replies[0].text).toContain("/registro");
    const rate = await chat(port, ["tasa"]);
    expect(rate.replies[0].text).toContain("1 EUR");
    const send = await chat(port, ["enviar"]);
    expect(send.replies[0].text).toContain("vincula este número");
  });

  it("vincula con código", async () => {
    const { port } = fakePort({ client: null });
    expect((await chat(port, ["VINCULAR ABCD-EFGH"])).replies[0].text).toContain("vinculado");
    expect((await chat(port, ["VINCULAR ZZZZ-ZZZZ"])).replies[0].text).toContain("no válido");
  });

  it("envío completo: beneficiario, importe, confirmar con transferencia", async () => {
    const { port, calls } = fakePort();
    const r = await chat(port, ["1", "1", "100", "1"]);
    expect(calls).toContain("quote:EUR:100:VES");
    expect(calls).toContain("order:q1:b1:bank_transfer");
    expect(r.state).toEqual(IDLE);
    expect(r.replies.map((x) => x.text).join("\n")).toContain("IBAN: ES00 0000");
    expect(r.replies.map((x) => x.text).join("\n")).toContain("Concepto: *YU-261218-ABC123*");
  });

  it("atajo «enviar 100 €» va directo a la cotización tras elegir beneficiario", async () => {
    const { port, calls } = fakePort();
    const r = await chat(port, ["enviar 100 €", { text: "Luis Gil", optionId: "ben_b2" }]);
    expect(calls).toContain("quote:EUR:100:USDT");
    expect(r.state.step).toBe("confirm");
    expect(r.replies[0].text).toContain("Cotización");
  });

  it("entiende las órdenes básicas en inglés", async () => {
    const { port, calls } = fakePort();
    await chat(port, ["send 50 €", "1"]);
    expect(calls).toContain("quote:EUR:50:VES");
    expect((await chat(port, ["rate"])).replies[0].text).toContain("1 EUR");
  });

  it("cancelar anula la cotización y no crea operación", async () => {
    const { port, calls } = fakePort();
    const r = await chat(port, ["enviar", "1", "50", "cancelar"]);
    expect(calls).toContain("cancelq:q1");
    expect(calls.some((c) => c.startsWith("order:"))).toBe(false);
    expect(r.state).toEqual(IDLE);
  });

  it("sin KYC aprobado no deja enviar", async () => {
    const { port, calls } = fakePort({ client: { userId: "u1", firstName: "Ana", kycApproved: false, defaultCurrency: "EUR" } });
    const r = await chat(port, ["enviar"]);
    expect(r.replies[0].text).toContain("verificar tu identidad");
    expect(calls).toHaveLength(0);
  });

  it("número de beneficiario fuera de rango", async () => {
    const { port } = fakePort();
    const r = await chat(port, ["enviar", "7"]);
    expect(r.state.step).toBe("pick_beneficiary");
    expect(r.replies[0].text).toContain("del 1 al 2");
  });

  it("error de la base de datos al cotizar se muestra y permite reintentar", async () => {
    const { port } = fakePort({ createQuote: async () => ({ ok: false, error: "el importe debe estar entre 10 y 3000 EUR." }) });
    const r = await chat(port, ["enviar", "1", "5"]);
    expect(r.replies[0].text).toContain("entre 10 y 3000");
    expect(r.state.step).toBe("amount");
  });

  it("estado por referencia y lista de operaciones", async () => {
    const { port } = fakePort();
    expect((await chat(port, ["estado YU-261218-ABC123"])).replies[0].text).toContain("Pendiente de pago");
    expect((await chat(port, ["operaciones"])).replies[0].list?.rows[0].id).toBe(`order_${order.id}`);
  });

  it("paso a una persona: el asistente calla hasta MENU", async () => {
    const { port, calls } = fakePort();
    const r = await chat(port, ["agente"]);
    expect(calls).toContain("handoff:agente");
    expect(r.replies[0].text).toContain("persona del equipo");
    const open = { ...port, handoffOpen: true };
    expect((await respond({ text: "tengo una duda" }, IDLE, open)).replies).toHaveLength(0);
    const back = await respond({ text: "menu" }, IDLE, open);
    expect(calls).toContain("close");
    expect(back.replies[0].text).toContain("asistente automático");
  });
});

describe("whatsapp · Cloud API", () => {
  it("firma del webhook", () => {
    const body = '{"a":1}';
    const sig = "sha256=" + createHmac("sha256", "secreto").update(body).digest("hex");
    expect(verifySignature(body, sig, "secreto")).toBe(true);
    expect(verifySignature(body, sig, "otro")).toBe(false);
    expect(verifySignature(body, null, "secreto")).toBe(false);
  });

  it("lee texto, botones y tipos no soportados; ignora estados", () => {
    const payload = {
      entry: [{ changes: [
        { field: "messages", value: { messages: [
          { id: "m1", from: "34600112233", timestamp: "1", type: "text", text: { body: "hola" } },
          { id: "m2", from: "34600112233", timestamp: "1", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "menu", title: "Menú" } } },
          { id: "m3", from: "34600112233", timestamp: "1", type: "image", image: {} },
          { id: "m4", from: "bad", type: "text", text: { body: "x" } },
        ] } },
        { field: "messages", value: { statuses: [{ id: "s1" }] } },
      ] }],
    };
    const out = parseWebhook(payload);
    expect(out.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    expect(out[1].optionId).toBe("menu");
    expect(out[2].unsupported).toBe("image");
  });

  it("convierte respuestas en mensajes interactivos con los límites de Meta", () => {
    const p = toCloudPayload("34600", { text: "x", buttons: [{ id: "a", title: "Un título demasiado largo" }] }) as { interactive: { action: { buttons: { reply: { title: string } }[] } } };
    expect(p.interactive.action.buttons[0].reply.title.length).toBeLessThanOrEqual(20);
    const t = toCloudPayload("34600", { text: "y".repeat(2000), buttons: [{ id: "a", title: "b" }] }) as { type: string };
    expect(t.type).toBe("text"); // cuerpo demasiado largo para interactivo
  });

  it("sin credenciales completas queda en modo simulador", () => {
    expect(cloudConfig({} as NodeJS.ProcessEnv)).toBeNull();
    expect(cloudConfig({ WHATSAPP_ACCESS_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "123456", WHATSAPP_APP_SECRET: "s", WHATSAPP_VERIFY_TOKEN: "0123456789abcdef" } as unknown as NodeJS.ProcessEnv)?.graphVersion).toBe("v23.0");
  });
});
