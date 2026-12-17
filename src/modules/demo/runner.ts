import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DEMO_RATES, DEMO_VES_ACCOUNT, EXISTING_DEMO_CLIENT, buildDemoPlan,
  type DemoClient, type DemoOrder, type DemoPlan,
} from "./plan";
import { paymentReceipt, payoutReceipt } from "./receipts";

/**
 * Ejecuta el plan de demostración por tramos (cada llamada avanza hasta agotar el tiempo).
 * Todo pasa por las funciones system_demo_* de la base de datos, que recorren el flujo real.
 * Las dependencias se inyectan para poder probarlo fuera de Next.js.
 */

export interface DemoDeps {
  db: SupabaseClient;
  seal: (value: string) => { enc: string; hash: string; last4: string };
}

export interface DemoCursor {
  anchor: string;
  phase: "setup" | "orders" | "done";
  next: number;
  done: number;
  failed: number;
}

export interface DemoChunkResult {
  cursor: DemoCursor;
  total: number;
  log: string[];
}

const BANK_NAMES: Record<string, string> = {
  "0102": "Banco de Venezuela", "0134": "Banesco", "0105": "Mercantil", "0108": "BBVA Provincial",
  "0191": "BNC", "0172": "Bancamiga", "0114": "Bancaribe", "0174": "Banplus", "0171": "Banco Activo",
  "0163": "Banco del Tesoro",
};

const NEEDS_PROOF = new Set(["completed", "refunded", "under_review", "proof_uploaded", "payment_under_review",
  "funds_confirmed", "pending_payout", "payout_sent"]);
const NEEDS_PAYOUT = new Set(["completed", "payout_sent"]);

async function rpc<T>(db: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

function hashNum(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0).toString().padStart(10, "0");
}

async function existingDemoClientId(db: SupabaseClient) {
  const { data } = await db.from("users").select("id").ilike("email", "cliente.demo@%").maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

function daysAgo(anchor: string, days: number) {
  return new Date(new Date(anchor).getTime() - days * 86_400_000).toISOString();
}

async function setup(deps: DemoDeps, plan: DemoPlan, log: string[]) {
  const { db, seal } = deps;
  for (const r of DEMO_RATES) {
    await rpc(db, "system_demo_rate", { p: { currency: r.currency, payout_currency: r.payout, rate: r.rate, reference: r.reference } });
  }
  log.push("Tasas EUR, USD y CAD (a VES y USDT) alineadas con el mercado");
  await rpc(db, "system_demo_treasury", {
    p: {
      kind: "account", name: DEMO_VES_ACCOUNT.name, bank_name: DEMO_VES_ACCOUNT.bankName, country: "VE",
      currency: "VES", purpose: "payout", holder_name: "YUYO APP, S.L. (DEMO)", account_masked: DEMO_VES_ACCOUNT.masked,
      opening_balance: DEMO_VES_ACCOUNT.openingBalance, at: daysAgo(plan.anchor, 62),
    },
  });
  for (const c of plan.clients) {
    let userId: string | null;
    if (c.key === EXISTING_DEMO_CLIENT) {
      userId = await existingDemoClientId(db);
      if (!userId) {
        log.push("Aviso: no existe cliente.demo; se omite su historial");
        continue;
      }
    } else {
      const doc = seal(c.documentNumber);
      userId = await rpc<string>(db, "system_demo_client", {
        p: {
          email: c.email, first_name: c.firstName, last_name: c.lastName, phone: c.phone, country: c.country,
          city: c.city, region: c.region, address: c.address, postal_code: c.postalCode, document_type: c.documentType,
          document_country: c.documentCountry, document_enc: doc.enc, document_hash: doc.hash, document_last4: doc.last4,
          date_of_birth: c.dateOfBirth, locale: c.locale, created_at: daysAgo(plan.anchor, c.createdDaysAgo),
        },
      });
    }
    for (const [i, b] of c.beneficiaries.entries()) {
      const doc = seal(b.documentNumber);
      const acct = b.accountNumber ? seal(b.accountNumber) : null;
      await rpc(db, "system_demo_beneficiary", {
        p_user: userId,
        p: {
          first_name: b.firstName, last_name: b.lastName, alias: b.alias, document_type: b.documentType,
          document_enc: doc.enc, document_hash: doc.hash, document_last4: doc.last4, payout_method: b.payoutMethod,
          bank_code: b.bankCode, account_type: b.accountType, account_enc: acct?.enc ?? null,
          account_hash: acct?.hash ?? null, account_last4: acct?.last4 ?? null, pago_movil_phone: b.pagoMovilPhone,
          created_at: daysAgo(plan.anchor, c.createdDaysAgo - 0.1 - i * 0.05),
        },
      });
    }
  }
  log.push(`${plan.clients.length - 1} clientes ficticios con identidad verificada y sus beneficiarios`);
}

interface Maps {
  users: Map<string, { id: string; name: string }>;
  bens: Map<string, { id: string; name: string; bank: string; pagoMovil: boolean }>;
}

async function loadMaps(deps: DemoDeps, plan: DemoPlan): Promise<Maps> {
  const { db } = deps;
  const users = new Map<string, { id: string; name: string }>();
  const emails = plan.clients.filter((c) => c.key !== EXISTING_DEMO_CLIENT).map((c) => c.email);
  const { data: rows } = await db.from("users").select("id, email").in("email", emails);
  const byEmail = new Map((rows ?? []).map((r) => [r.email as string, r.id as string]));
  for (const c of plan.clients) {
    if (c.key === EXISTING_DEMO_CLIENT) {
      const id = await existingDemoClientId(db);
      if (id) {
        const { data: p } = await db.from("user_profiles").select("first_name, last_name").eq("user_id", id).maybeSingle();
        users.set(c.key, { id, name: p ? `${p.first_name} ${p.last_name}` : "Cliente Demo" });
      }
    } else {
      const id = byEmail.get(c.email);
      if (id) users.set(c.key, { id, name: `${c.firstName} ${c.lastName}` });
    }
  }
  const bens = new Map<string, { id: string; name: string; bank: string; pagoMovil: boolean }>();
  const ids = [...users.values()].map((u) => u.id);
  const { data: brows } = await db.from("beneficiaries").select("id, user_id, first_name, last_name").in("user_id", ids);
  for (const c of plan.clients) {
    const u = users.get(c.key);
    if (!u) continue;
    for (const b of c.beneficiaries) {
      const row = (brows ?? []).find((r) => r.user_id === u.id && r.first_name === b.firstName && r.last_name === b.lastName);
      if (row) {
        bens.set(`${c.key}/${b.key}`, {
          id: row.id as string, name: `${b.firstName} ${b.lastName}`,
          bank: BANK_NAMES[b.bankCode] ?? b.bankCode, pagoMovil: b.payoutMethod === "pago_movil",
        });
      }
    }
  }
  return { users, bens };
}

async function treasuryBefore(deps: DemoDeps, plan: DemoPlan, orderIndex: number, log: string[]) {
  const { db } = deps;
  for (const t of plan.treasury.filter((x) => x.beforeOrder === orderIndex)) {
    const from = `Cobro ${t.from} (DEMO)`;
    const { data: acc } = await db.from("bank_accounts").select("id").eq("name", from).maybeSingle();
    if (!acc) continue;
    const { data: bal } = await db.from("bank_account_balances").select("available").eq("bank_account_id", acc.id).maybeSingle();
    const available = Number(bal?.available ?? 0);
    const out = Math.floor((available * t.share) / 100) * 100;
    if (out < 500) continue;
    const ref = DEMO_RATES.find((r) => r.currency === t.from && r.payout === "VES")?.reference ?? 1000;
    const amountIn = Math.round(out * ref * 0.995);
    await rpc(db, "system_demo_treasury", {
      p: {
        kind: "purchase", from_name: from, to_name: DEMO_VES_ACCOUNT.name, amount_out: out, amount_in: amountIn,
        description: `Compra de liquidez ${t.from} → VES (DEMO)`, reference: `LIQ-${hashNum(t.at).slice(0, 6)}`, at: t.at,
      },
    });
    log.push(`Compra de liquidez: ${out} ${t.from} → ${amountIn.toLocaleString("es-ES")} VES`);
  }
}

async function runOrder(deps: DemoDeps, maps: Maps, o: DemoOrder): Promise<string> {
  const { db } = deps;
  const user = maps.users.get(o.clientKey);
  const ben = maps.bens.get(`${o.clientKey}/${o.beneficiaryKey}`);
  if (!user || !ben) return "omitida (falta cliente o beneficiario)";
  const started = await rpc<{ order_id: string; started_at: string; reference: string }>(db, "system_demo_order_start", {
    p: { user_id: user.id, beneficiary_id: ben.id, currency: o.currency, amount: o.amount, created_at: o.createdAt },
  });
  const created = new Date(o.createdAt);
  const p: Record<string, unknown> = {
    order_id: started.order_id, started_at: started.started_at, created_at: o.createdAt, target: o.target,
    ...(o.risk ? { risk: o.risk } : {}),
  };
  if (NEEDS_PROOF.has(o.target)) {
    const r = await paymentReceipt({
      reference: started.reference, sender: user.name, amount: o.amount, currency: o.currency,
      date: new Date(created.getTime() + 12 * 60_000), operationId: `TRF${hashNum(started.order_id)}`,
    });
    const path = `${user.id}/orders/${started.order_id}/${randomUUID()}.pdf`;
    const { error } = await db.storage.from("payment-proofs").upload(path, r.bytes, { contentType: "application/pdf" });
    if (error) throw new Error(`subida de comprobante: ${error.message}`);
    Object.assign(p, { proof_path: path, proof_filename: r.filename, proof_size: r.size, proof_sha256: r.sha256 });
  }
  if (NEEDS_PAYOUT.has(o.target)) {
    const { data: ord } = await db.from("remittance_orders").select("receive_amount").eq("id", started.order_id).single();
    const bankReference = `${ben.pagoMovil ? "PM" : "TR"}${hashNum(started.order_id + "p")}`;
    const r = await payoutReceipt({
      reference: started.reference, beneficiary: ben.name, bank: ben.bank, amount: Number(ord?.receive_amount ?? 0),
      date: new Date(created.getTime() + 82 * 60_000), bankReference, pagoMovil: ben.pagoMovil,
    });
    const path = `${user.id}/orders/${started.order_id}/payout-${randomUUID()}.pdf`;
    const { error } = await db.storage.from("payout-proofs").upload(path, r.bytes, { contentType: "application/pdf" });
    if (error) throw new Error(`subida de justificante de pago: ${error.message}`);
    Object.assign(p, {
      payout_path: path, payout_filename: r.filename, payout_size: r.size, payout_sha256: r.sha256,
      bank_reference: bankReference,
    });
  }
  try {
    return await rpc<string>(db, "system_demo_order_finish", { p });
  } catch (e) {
    // Si el flujo no se pudo completar, la operación queda cancelada (y fechada) en lugar de abierta
    await rpc<string>(db, "system_demo_order_finish", { p: { ...p, target: "cancelled", risk: undefined } });
    return `cancelled · ${(e as Error).message}`;
  }
}

/** Avanza el historial hasta `budgetMs` milisegundos. */
export async function runDemoChunk(deps: DemoDeps, cursorIn: DemoCursor | null, budgetMs = 20_000): Promise<DemoChunkResult> {
  const t0 = Date.now();
  const cursor: DemoCursor = cursorIn ?? { anchor: new Date().toISOString(), phase: "setup", next: 0, done: 0, failed: 0 };
  const plan = buildDemoPlan(cursor.anchor);
  const log: string[] = [];
  if (cursor.phase === "setup") {
    await setup(deps, plan, log);
    cursor.phase = "orders";
  }
  if (cursor.phase === "orders") {
    const maps = await loadMaps(deps, plan);
    while (cursor.next < plan.orders.length && Date.now() - t0 < budgetMs) {
      const o = plan.orders[cursor.next];
      await treasuryBefore(deps, plan, cursor.next, log);
      try {
        const result = await runOrder(deps, maps, o);
        if (result.includes("·") || result.startsWith("omitida")) cursor.failed++;
        else cursor.done++;
        if (result.includes("·")) log.push(`Operación ${o.index + 1}: ${result}`);
      } catch (e) {
        cursor.failed++;
        log.push(`Operación ${o.index + 1}: ${(e as Error).message}`);
      }
      cursor.next++;
    }
    if (cursor.next >= plan.orders.length) cursor.phase = "done";
  }
  await rpc(deps.db, "system_demo_progress", { p: cursor });
  return { cursor, total: plan.orders.length, log };
}

export function demoPlanSummary(anchor = new Date().toISOString()) {
  const plan = buildDemoPlan(anchor);
  const byTarget: Record<string, number> = {};
  for (const o of plan.orders) byTarget[o.target] = (byTarget[o.target] ?? 0) + 1;
  return {
    clients: plan.clients.length - 1,
    beneficiaries: plan.clients.reduce((a, c: DemoClient) => a + c.beneficiaries.length, 0),
    orders: plan.orders.length,
    byTarget,
  };
}
