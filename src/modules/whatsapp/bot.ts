import { formatMoney, formatRate, SOURCE_CURRENCIES, type SourceCurrency } from "@/lib/money";
import { formatMadrid } from "@/lib/time";
import { ORDER_STATUS_LABELS, type OrderStatus } from "@/modules/orders/status";
import { PAYMENT_DETAIL_LABELS } from "@/modules/orders/display";
import { normalizeText, parseAmount, parseLinkCommand, parseOrderReference } from "./parse";
import type { BotInput, BotPort, BotReply, BotState, OrderView } from "./types";

/**
 * Asistente de YUYO por WhatsApp. Máquina de estados pura: recibe el mensaje, el
 * estado de la conversación y un puerto de datos; devuelve las respuestas y el nuevo
 * estado. No conoce el transporte (simulador o WhatsApp Cloud API).
 *
 * Por WhatsApp se puede: consultar la tasa, enviar dinero a un beneficiario YA
 * registrado, ver operaciones y recibir avisos. Altas y cambios de beneficiarios,
 * verificación de identidad y perfil: solo en la web.
 */
export const IDLE: BotState = { step: "idle" };

type Out = { replies: BotReply[]; state: BotState };

const MENU_ROWS = [
  { id: "menu_send", title: "Enviar dinero", description: "A un beneficiario guardado" },
  { id: "menu_rate", title: "Ver la tasa de hoy", description: "Cuánto recibe tu familia" },
  { id: "menu_orders", title: "Mis operaciones", description: "Estado de tus envíos" },
  { id: "menu_beneficiaries", title: "Mis beneficiarios", description: "A quién puedes enviar" },
  { id: "menu_help", title: "Ayuda", description: "Cómo funciona y contacto" },
];

const CURRENCY_FLAG: Record<SourceCurrency, string> = { EUR: "🇪🇺", USD: "🇺🇸", CAD: "🇨🇦" };

function menu(port: BotPort, greeting?: string): BotReply {
  const name = port.client?.firstName;
  const head = greeting ?? (name ? `Hola, ${name} 👋` : "Hola 👋");
  return {
    text:
      `${head}\n¿Qué quieres hacer?\n\n` +
      MENU_ROWS.map((r, i) => `*${i + 1}.* ${r.title}`).join("\n") +
      `\n\nResponde con el número o pulsa *Ver opciones*.`,
    list: { button: "Ver opciones", rows: MENU_ROWS },
  };
}

function linkHelp(port: BotPort): BotReply {
  return {
    text:
      "Hola 👋 Soy el asistente de *YUYO*.\n\n" +
      "Para enviar dinero por WhatsApp, primero vincula este número a tu cuenta:\n" +
      `1. Entra en ${port.siteUrl}/cuenta/whatsapp\n` +
      "2. Pulsa *Generar código*\n" +
      "3. Envíame aquí: *VINCULAR ABCD-EFGH* (con tu código)\n\n" +
      `¿Aún no tienes cuenta? Regístrate y verifica tu identidad (unos minutos): ${port.siteUrl}/registro\n\n` +
      "Mientras tanto puedes escribir *TASA* para ver el cambio de hoy o *AGENTE* para hablar con una persona.",
  };
}

const back: BotReply["buttons"] = [{ id: "menu", title: "Menú" }];

function intentOf(input: BotInput, state: BotState): string | null {
  if (input.optionId) return input.optionId;
  const t = normalizeText(input.text);
  // Dentro de un flujo, los números responden a ese paso (no al menú)
  if (state.step !== "idle" && /^\d+([.,]\d+)?$/.test(t)) return null;
  if (/^(hola|buenas|buenos dias|buenas tardes|buenas noches|hi|hello|menu|inicio|0|empezar)\b/.test(t)) return "menu";
  if (/^(cancelar|salir|stop|no)$/.test(t)) return "cancel";
  if (/^(agente|agent|persona|humano|human|asesor|hablar con (una persona|alguien|un agente))$/.test(t)) return "agent";
  if (/^(ayuda|help|soporte|5)$/.test(t)) return "menu_help";
  if (/^(tasa|tasas|cambio|precio|rate|rates|2)$/.test(t)) return "menu_rate";
  if (/^(operaciones|mis operaciones|estado|envios|status|transfers|3)$/.test(t)) return "menu_orders";
  if (/^(beneficiarios|mis beneficiarios|recipients|4)$/.test(t)) return "menu_beneficiaries";
  if (/^(enviar|enviar dinero|mandar|send|1)$/.test(t)) return "menu_send";
  if (/^(enviar|mandar|envio|send)\s+\S/.test(t) && parseAmount(t)) return "send_amount";
  return null;
}

export async function respond(input: BotInput, state: BotState, port: BotPort): Promise<Out> {
  const text = input.text.trim();

  // Conversación en manos del equipo: el asistente no interviene salvo para volver al menú
  if (port.handoffOpen) {
    if (input.optionId === "menu" || /^(menu|inicio|salir)$/.test(normalizeText(text))) {
      await port.closeHandoff();
      return { replies: [port.client ? menu(port, "De acuerdo, vuelves al asistente automático.") : linkHelp(port)], state: IDLE };
    }
    return { replies: [], state: IDLE };
  }

  // Vinculación: funciona en cualquier momento
  const code = parseLinkCommand(text);
  if (code) {
    const r = await port.link(code);
    if (!r.ok) return { replies: [{ text: r.error }], state: IDLE };
    return {
      replies: [
        { text: `✅ Listo, ${r.value.firstName}. Este número ya está vinculado a tu cuenta YUYO.\nTe avisaremos por aquí de cada cambio en tus envíos.` },
      ],
      state: IDLE,
    };
  }

  const intent = intentOf(input, state);

  if (intent === "agent") {
    if (state.step === "confirm") await port.cancelQuote(state.quoteId);
    await port.openHandoff(text.slice(0, 300));
    return {
      replies: [{
        text:
          "👤 Te paso con una persona del equipo YUYO. Escribe aquí tu consulta y te responderemos en este chat (horario de atención: lunes a viernes, 9:00 a 19:00, hora de España).\n\n" +
          "Para volver al asistente automático escribe *MENU*.",
      }],
      state: IDLE,
    };
  }

  // Sin vincular: tasa, ayuda y agente
  if (!port.client) {
    if (intent === "menu_rate") return { replies: [await rates(port, "EUR", true)], state: IDLE };
    if (/^vincular\b/i.test(normalizeText(text))) {
      return { replies: [{ text: "Ese código no tiene el formato correcto. Debe ser como *VINCULAR ABCD-EFGH*." }], state: IDLE };
    }
    return { replies: [linkHelp(port)], state: IDLE };
  }

  if (intent === "menu") return { replies: [menu(port)], state: IDLE };
  if (intent === "cancel") {
    if (state.step === "confirm") await port.cancelQuote(state.quoteId);
    return { replies: [menu(port, state.step === "idle" ? undefined : "Hecho, he cancelado el envío en curso.")], state: IDLE };
  }

  // Referencia de operación en cualquier punto: "¿cómo va YU-261218-AB12CD?"
  const ref = parseOrderReference(text);
  if (ref && state.step !== "confirm") {
    const o = await port.orderByReference(ref);
    return { replies: [o ? orderDetail(o, port) : { text: `No encuentro la operación ${ref} en tu cuenta.`, buttons: back }], state: IDLE };
  }

  // Respuestas dentro de un flujo
  if (state.step === "pick_beneficiary" && !intent?.startsWith("menu_")) return pickBeneficiary(input, state, port);
  if (state.step === "amount" && !intent?.startsWith("menu_")) return amountStep(input, state, port);
  if (state.step === "confirm") {
    const out = await confirmStep(input, state, port);
    if (out) return out;
  }

  switch (intent) {
    case "menu_send":
      return startSend(port);
    case "send_amount": {
      const p = parseAmount(text)!;
      return startSend(port, p.amount, p.currency ?? port.client.defaultCurrency);
    }
    case "menu_rate":
      return { replies: [await rates(port, port.client.defaultCurrency, false)], state: IDLE };
    case "menu_orders":
      return { replies: [await ordersList(port)], state: IDLE };
    case "menu_beneficiaries":
      return { replies: [await beneficiariesList(port)], state: IDLE };
    case "menu_help":
      return { replies: [help(port)], state: IDLE };
    default:
      if (intent?.startsWith("order_")) {
        const orders = await port.recentOrders();
        const o = orders.find((x) => `order_${x.id}` === intent);
        return { replies: [o ? orderDetail(o, port) : { text: "No encuentro esa operación.", buttons: back }], state: IDLE };
      }
      return { replies: [menu(port, "No te he entendido 🤔")], state: IDLE };
  }
}

async function rates(port: BotPort, preferred: SourceCurrency, publicView: boolean): Promise<BotReply> {
  const order = [preferred, ...SOURCE_CURRENCIES.filter((c) => c !== preferred)];
  const lines: string[] = [];
  for (const cur of order) {
    const rs = await port.activeRates(cur);
    for (const r of rs) {
      lines.push(`${CURRENCY_FLAG[cur]} 1 ${cur} = *${formatRate(r.rate)} ${r.payout === "VES" ? "Bs" : "USDT"}*`);
    }
  }
  if (lines.length === 0) return { text: "Ahora mismo no hay tasas publicadas. Inténtalo en unos minutos.", buttons: publicView ? undefined : back };
  return {
    text:
      `💱 *Tasa YUYO de hoy*\n\n${lines.join("\n")}\n\n` +
      "La comisión depende del importe. La tasa queda fija cuando confirmas el envío." +
      (publicView ? "" : "\n\n¿Enviamos? Escribe *1* o pulsa *Enviar*."),
    buttons: publicView ? undefined : [{ id: "menu_send", title: "Enviar" }, { id: "menu", title: "Menú" }],
  };
}

async function startSend(port: BotPort, amount?: string, currency?: SourceCurrency): Promise<Out> {
  if (!port.client!.kycApproved) {
    return {
      replies: [{
        text: `Para enviar dinero necesitamos verificar tu identidad (lo exige la ley). Hazlo en ${port.siteUrl}/cuenta/verificacion y vuelve aquí.`,
        buttons: back,
      }],
      state: IDLE,
    };
  }
  const bens = (await port.beneficiaries()).slice(0, 10);
  if (bens.length === 0) {
    return {
      replies: [{
        text: `Aún no tienes beneficiarios. Por seguridad se añaden en la web: ${port.siteUrl}/cuenta/beneficiarios/nuevo\nCuando lo tengas, escribe *ENVIAR*.`,
        buttons: back,
      }],
      state: IDLE,
    };
  }
  return {
    replies: [{
      text: (amount && currency ? `Vas a enviar *${formatMoney(amount, currency)}*. ` : "") + "¿A quién le envías?\n\n" + bens.map((b, i) => `*${i + 1}.* ${b.name}\n    ${b.account}`).join("\n") + "\n\nResponde con el número.",
      list: {
        button: "Elegir beneficiario",
        rows: bens.map((b) => ({ id: `ben_${b.id}`, title: b.name.slice(0, 24), description: b.account.slice(0, 72) })),
      },
    }],
    state: { step: "pick_beneficiary", ids: bens.map((b) => b.id), amount, currency },
  };
}

async function pickBeneficiary(input: BotInput, state: Extract<BotState, { step: "pick_beneficiary" }>, port: BotPort): Promise<Out> {
  let id: string | undefined;
  if (input.optionId?.startsWith("ben_")) id = input.optionId.slice(4);
  else {
    const n = Number(normalizeText(input.text));
    if (Number.isInteger(n) && n >= 1 && n <= state.ids.length) id = state.ids[n - 1];
  }
  const ben = id && state.ids.includes(id) ? (await port.beneficiaries()).find((b) => b.id === id) : undefined;
  if (!ben) return { replies: [{ text: `Responde con un número del 1 al ${state.ids.length}, o *CANCELAR*.` }], state };
  const cur = port.client!.defaultCurrency;
  const next: BotState = { step: "amount", beneficiaryId: ben.id, beneficiaryName: ben.name, payout: ben.payout };
  // «enviar 100 €»: el importe ya lo dio, pasamos directamente a la cotización
  if (state.amount) return amountStep({ text: `${state.amount} ${state.currency ?? cur}` }, next, port);
  return {
    replies: [{
      text:
        `Enviar a *${ben.name}* (${ben.payout === "VES" ? "cobra en bolívares" : "cobra en USDT"}).\n\n` +
        `¿Cuánto quieres enviar? Escribe el importe, por ejemplo *100* (${cur}) o *150 USD*.`,
    }],
    state: next,
  };
}

async function amountStep(input: BotInput, state: Extract<BotState, { step: "amount" }>, port: BotPort): Promise<Out> {
  const parsed = parseAmount(input.text);
  if (!parsed) return { replies: [{ text: "Escribe solo el importe, por ejemplo *100* o *250,50 EUR*. O *CANCELAR*." }], state };
  const currency = parsed.currency ?? port.client!.defaultCurrency;
  const q = await port.createQuote(currency, parsed.amount, state.payout);
  if (!q.ok) return { replies: [{ text: `${q.error}\n\nPrueba con otro importe o escribe *CANCELAR*.` }], state };
  const v = q.value;
  const cardAvailable = await port.cardAvailable(currency);
  const buttons = [
    { id: "pay_transfer", title: "Pagar transferencia" },
    ...(cardAvailable ? [{ id: "pay_card", title: "Pagar con tarjeta" }] : []),
    { id: "cancel", title: "Cancelar" },
  ];
  return {
    replies: [{
      text:
        `🧾 *Cotización*\n\n` +
        `Envías: *${formatMoney(v.sendAmount, v.currency)}*\n` +
        `Comisión: ${formatMoney(v.feeAmount, v.currency)}\n` +
        `Tasa: ${formatRate(v.rate)}\n` +
        `*${state.beneficiaryName}* recibe: *${formatMoney(v.receiveAmount, v.payout)}*\n\n` +
        `Válida hasta las ${formatMadrid(v.expiresAt, { timeStyle: "short" })} (hora de España).\n` +
        `Al confirmar aceptas las condiciones del servicio: ${port.siteUrl}/legal\n\n` +
        `*1.* Confirmar y pagar por transferencia\n` +
        (cardAvailable ? `*2.* Confirmar y pagar con tarjeta\n` : "") +
        `*${cardAvailable ? 3 : 2}.* Cancelar`,
      buttons,
    }],
    state: {
      step: "confirm",
      beneficiaryId: state.beneficiaryId,
      beneficiaryName: state.beneficiaryName,
      quoteId: v.id,
      currency,
      payout: state.payout,
      cardAvailable,
    },
  };
}

async function confirmStep(input: BotInput, state: Extract<BotState, { step: "confirm" }>, port: BotPort): Promise<Out | null> {
  const t = normalizeText(input.text);
  let choice = input.optionId;
  if (!choice) {
    if (t === "1" || t === "confirmar" || t === "si") choice = "pay_transfer";
    else if (t === "2" && state.cardAvailable) choice = "pay_card";
    else if (t === (state.cardAvailable ? "3" : "2")) choice = "cancel";
    else if (t === "tarjeta" && state.cardAvailable) choice = "pay_card";
    else if (t === "transferencia") choice = "pay_transfer";
  }
  if (choice === "cancel") {
    await port.cancelQuote(state.quoteId);
    return { replies: [menu(port, "Envío cancelado. No se ha creado ninguna operación.")], state: IDLE };
  }
  if (choice !== "pay_transfer" && choice !== "pay_card") {
    if (choice?.startsWith("menu")) return null; // deja que el menú lo gestione
    return { replies: [{ text: "Responde *1* para confirmar, o *CANCELAR*." }], state };
  }
  const r = await port.createOrder(state.quoteId, state.beneficiaryId, choice === "pay_card" ? "card" : "bank_transfer");
  if (!r.ok) return { replies: [{ text: r.error, buttons: back }], state: IDLE };
  return { replies: paymentReplies(r.value, port), state: IDLE };
}

function paymentReplies(o: OrderView, port: BotPort): BotReply[] {
  const link = `${port.siteUrl}/cuenta/operaciones/${o.id}`;
  const head = `✅ *Operación ${o.reference} creada*\n${o.beneficiaryName} recibirá *${formatMoney(o.receiveAmount, o.payout)}*.`;
  if (o.paymentMethod === "card") {
    return [{ text: `${head}\n\n💳 Paga con tarjeta en la página segura de Stripe:\n${link}\n\nTe aviso por aquí en cuanto se confirme el pago.` }];
  }
  const pi = o.instructions;
  const details = pi?.details
    ? Object.entries(pi.details)
        .map(([k, v]) => (k === "notice" ? `⚠️ ${v}` : `${PAYMENT_DETAIL_LABELS[k] ?? k}: ${v}`))
        .join("\n")
    : "";
  return [
    { text: head },
    {
      text:
        `🏦 *Haz la transferencia*\n\n` +
        (pi
          ? `Importe: *${formatMoney(pi.amount, pi.currency)}*\nBanco: ${pi.bank}\nTitular: ${pi.holder}\n${details}\nConcepto: *${pi.concept}*\n\n`
          : "") +
        (o.paymentDueAt ? `Plazo: hasta las ${formatMadrid(o.paymentDueAt, { timeStyle: "short" })} (hora de España).\n` : "") +
        `La cuenta de origen debe estar a tu nombre.\n\n` +
        `Después sube el justificante aquí: ${link}`,
      buttons: [{ id: `order_${o.id}`, title: "Ver estado" }, { id: "menu", title: "Menú" }],
    },
  ];
}

function statusLabel(status: string): string {
  return ORDER_STATUS_LABELS[status as OrderStatus]?.es ?? status;
}

const STATUS_EMOJI: Record<string, string> = {
  completed: "✅", beneficiary_paid: "✅", payout_sent: "📤", pending_payment: "⏳", proof_uploaded: "📎",
  payment_under_review: "🔎", funds_confirmed: "💶", pending_payout: "🇻🇪", cancelled: "✖️", payment_expired: "⌛",
};

async function ordersList(port: BotPort): Promise<BotReply> {
  const orders = (await port.recentOrders()).slice(0, 5);
  if (orders.length === 0) return { text: "Todavía no tienes operaciones. Escribe *1* para hacer tu primer envío.", buttons: back };
  return {
    text:
      "📋 *Tus últimas operaciones*\n\n" +
      orders
        .map((o) => `${STATUS_EMOJI[o.status] ?? "•"} *${o.reference}*\n    ${formatMoney(o.sendAmount, o.currency)} → ${o.beneficiaryName}\n    ${statusLabel(o.status)}`)
        .join("\n\n") +
      "\n\nEscribe una referencia para ver el detalle.",
    list: {
      button: "Ver detalle",
      rows: orders.map((o) => ({ id: `order_${o.id}`, title: o.reference, description: `${statusLabel(o.status)} · ${o.beneficiaryName}`.slice(0, 72) })),
    },
  };
}

function orderDetail(o: OrderView, port: BotPort): BotReply {
  const pending = o.status === "pending_payment" || o.status === "payment_not_found";
  return {
    text:
      `${STATUS_EMOJI[o.status] ?? "•"} *${o.reference}*\n\n` +
      `Estado: *${statusLabel(o.status)}*\n` +
      `Envías: ${formatMoney(o.sendAmount, o.currency)}\n` +
      `${o.beneficiaryName} recibe: ${formatMoney(o.receiveAmount, o.payout)}\n` +
      `Creada: ${formatMadrid(o.createdAt)}\n` +
      (pending && o.paymentDueAt ? `Paga antes de: ${formatMadrid(o.paymentDueAt)}\n` : "") +
      `\nDetalle y justificantes: ${port.siteUrl}/cuenta/operaciones/${o.id}`,
    buttons: [{ id: "menu_orders", title: "Mis operaciones" }, { id: "menu", title: "Menú" }],
  };
}

async function beneficiariesList(port: BotPort): Promise<BotReply> {
  const bens = await port.beneficiaries();
  return {
    text:
      (bens.length
        ? "👥 *Tus beneficiarios*\n\n" + bens.slice(0, 10).map((b, i) => `*${i + 1}.* ${b.name}\n    ${b.account}`).join("\n")
        : "Aún no tienes beneficiarios.") +
      `\n\nPor seguridad, los beneficiarios se añaden o cambian solo en la web: ${port.siteUrl}/cuenta/beneficiarios`,
    buttons: bens.length ? [{ id: "menu_send", title: "Enviar" }, { id: "menu", title: "Menú" }] : back,
  };
}

function help(port: BotPort): BotReply {
  return {
    text:
      "ℹ️ *Cómo funciona YUYO por WhatsApp*\n\n" +
      "• *ENVIAR*: eliges beneficiario, importe y confirmas.\n" +
      "• *TASA*: cambio de hoy.\n" +
      "• *ESTADO* o una referencia (YU-…): sigue tus envíos.\n" +
      "• *ENVIAR 100 €*: atajo con el importe.\n" +
      "• *CANCELAR*: sales de lo que estés haciendo.\n" +
      "• *AGENTE*: hablar con una persona del equipo.\n\n" +
      "🔒 Nunca te pediremos contraseñas ni códigos por WhatsApp. Los beneficiarios y tu identidad se gestionan en la web.\n\n" +
      `Más ayuda: ${port.siteUrl}/cuenta`,
    buttons: [{ id: "agent", title: "Hablar con persona" }, { id: "menu", title: "Menú" }],
  };
}
