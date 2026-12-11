import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { asUser, createAuthUser, expectError, inRollback, newPool } from "./helpers";
import { KEY, activeRate, createBen, staff } from "./fixtures";

const pool = newPool();
afterAll(() => pool.end());
const SHA = () => randomBytes(32).toString("hex");
const S = { aal: "aal2" as const };

/** Cliente verificado, tasa EUR 48 sobre referencia 50 (margen 4 %), cotización de 100 EUR. */
async function scenario(db: pg.PoolClient) {
  const fin = await staff(db, "finance_admin");
  const ops = await staff(db, "operations_admin");
  const sup = await staff(db, "super_admin");
  const aud = await staff(db, "auditor");
  const client = await createAuthUser(db);
  await db.query("update public.users set kyc_status = 'approved' where id = $1", [client.id]);
  await activeRate(db, fin, "48", "EUR", "50");
  const benId = await createBen(db, client.id);
  const order = async (amount = "100") => {
    const q = await asUser(db, client.id, async () => (await db.query("select id from public.create_quote('EUR', $1, $2)", [amount, KEY()])).rows[0].id);
    return asUser(db, client.id, async () => (await db.query("select public.create_order_from_quote($1, $2) id", [q, benId])).rows[0].id as string);
  };
  return { fin, ops, sup, aud, client: client.id, benId, order };
}

const ver = async (db: pg.PoolClient, id: string) => (await db.query("select row_version v from public.remittance_orders where id = $1", [id])).rows[0].v as number;
const go = async (db: pg.PoolClient, who: string, id: string, to: string, reason: string | null = null) =>
  asUser(db, who, async () => db.query("select public.admin_transition_order($1, $2, $3, $4)", [id, to, reason, await ver(db, id)]), S);

async function proof(db: pg.PoolClient, client: string, id: string) {
  const path = `${client}/orders/${id}/${randomUUID()}.pdf`;
  await db.query("insert into storage.objects (bucket_id, name) values ('payment-proofs', $1)", [path]);
  await asUser(db, client, () => db.query("select public.submit_payment_proof($1, $2, 'j.pdf', 'application/pdf', 10, $3)", [id, path, SHA()]));
}
async function payout(db: pg.PoolClient, s: { client: string; ops: string }, id: string) {
  const path = `${s.client}/orders/${id}/payout-${randomUUID()}.png`;
  await db.query("insert into storage.objects (bucket_id, name) values ('payout-proofs', $1)", [path]);
  await asUser(db, s.ops, async () =>
    db.query("select public.admin_register_payout($1, $2, $3, 'p.png', 'image/png', 9, $4, 'REF-1234', now())", [id, await ver(db, id), path, SHA()]), S);
}
/** Saldos al inicio de la prueba: las comprobaciones son por diferencia (la BD puede traer datos del E2E). */
const snapshot = async (db: pg.PoolClient) =>
  new Map((await db.query("select code, balance from public.ledger_account_balances")).rows.map((r) => [r.code as string, Number(r.balance)]));
const delta = async (db: pg.PoolClient, base: Map<string, number>, code: string) =>
  Math.round(((await balanceOf(db, code)) - (base.get(code) ?? 0)) * 100) / 100;
const balanceOf = async (db: pg.PoolClient, code: string) =>
  Number((await db.query("select balance from public.ledger_account_balances where code = $1", [code])).rows[0].balance);
const vesAccount = async (db: pg.PoolClient) =>
  (await db.query("select id from public.bank_accounts where name = 'Pagos VES (DEMO)'")).rows[0].id as string;
const available = async (db: pg.PoolClient, acc: string) =>
  (await db.query("select available, reserved from app.bank_account_balance($1)", [acc])).rows[0] as { available: string; reserved: string };
async function ledgerCheck(db: pg.PoolClient, who: string) {
  await db.query("set constraints all immediate"); // fuerza la comprobación diferida de cuadre
  return asUser(db, who, async () => (await db.query("select currency, difference from public.admin_ledger_check()")).rows, S);
}

describe("Contabilidad automática del ciclo de una orden", () => {
  it("fondos → reserva VES → pago: movimientos, asientos cuadrados, comisión y margen", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const b0 = await snapshot(db);
      const ves = await vesAccount(db);
      const before = await available(db, ves);
      const id = await s.order();
      await proof(db, s.client, id);
      await go(db, s.ops, id, "payment_under_review");
      await go(db, s.ops, id, "funds_confirmed");
      const fin = await db.query("select kind, direction, amount, currency from public.treasury_movements where order_id = $1", [id]);
      expect(fin.rows).toEqual([{ kind: "client_funds_in", direction: "in", amount: "100.00", currency: "EUR" }]);

      await go(db, s.ops, id, "pending_payout");
      const o = (await db.query("select receive_amount_ves, net_amount, fee_amount from public.remittance_orders where id = $1", [id])).rows[0];
      expect(o.receive_amount_ves).toBe("4632.00");
      const res = await db.query("select bank_account_id, amount, status from public.liquidity_reservations where order_id = $1", [id]);
      expect(res.rows).toEqual([{ bank_account_id: ves, amount: "4632.00", status: "active" }]);
      const mid = await available(db, ves);
      expect(Number(before.available) - Number(mid.available)).toBeCloseTo(4632, 2);

      await payout(db, s, id);
      expect((await db.query("select status from public.liquidity_reservations where order_id = $1", [id])).rows[0].status).toBe("consumed");
      const after = await available(db, ves);
      expect(Number(after.available)).toBeCloseTo(Number(mid.available), 2); // la salida consume la reserva: no descuenta dos veces
      const c = (await db.query("select fee_amount, fx_margin_amount from public.commissions where order_id = $1", [id])).rows[0];
      expect(c).toEqual({ fee_amount: o.fee_amount, fx_margin_amount: "3.86" }); // 96,50 − 4.632/50
      expect(await delta(db, b0, "2000.EUR")).toBe(0);
      expect(await delta(db, b0, "4000.EUR")).toBeCloseTo(Number(o.fee_amount), 2);
      expect(await delta(db, b0, "4010.EUR")).toBeCloseTo(3.86, 2);
      for (const row of await ledgerCheck(db, s.fin)) expect(Number(row.difference)).toBe(0);
    }));

  it("sin liquidez VES suficiente no se puede aprobar el pago", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      await db.query("update public.bank_accounts set is_active = false where currency = 'VES' and purpose = 'payout'");
      const id = await s.order();
      await proof(db, s.client, id);
      await go(db, s.ops, id, "payment_under_review");
      await go(db, s.ops, id, "funds_confirmed");
      await expectError(go(db, s.ops, id, "pending_payout"), "Liquidez VES insuficiente");
    }));

  it("reembolso: libera la reserva y devuelve los fondos; no se cancela una orden con fondos", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const b0 = await snapshot(db);
      const id = await s.order();
      await proof(db, s.client, id);
      await go(db, s.ops, id, "payment_under_review");
      await go(db, s.ops, id, "funds_confirmed");
      await go(db, s.ops, id, "under_review", "Revisión de cumplimiento");
      await expectError(go(db, s.ops, id, "cancelled", "Cliente desiste del envío"), "inicia un reembolso");
      await go(db, s.ops, id, "pending_payout");
      await go(db, s.ops, id, "refund_pending", "Beneficiario no válido");
      expect((await db.query("select status, release_reason from public.liquidity_reservations where order_id = $1", [id])).rows[0].status).toBe("released");
      await go(db, s.ops, id, "refunded");
      const m = await db.query("select kind, direction, amount from public.treasury_movements where order_id = $1 order by created_at", [id]);
      expect(m.rows.map((r) => `${r.kind}:${r.direction}:${r.amount}`)).toEqual(["client_funds_in:in:100.00", "refund_out:out:100.00"]);
      expect(await delta(db, b0, "2000.EUR")).toBe(0);
      expect((await db.query("select count(*)::int n from public.commissions where order_id = $1", [id])).rows[0].n).toBe(0);
      for (const row of await ledgerCheck(db, s.fin)) expect(Number(row.difference)).toBe(0);
    }));
});

describe("Tesorería manual", () => {
  it("alta de cuentas con asiento de apertura, compra de liquidez, traspaso y gasto bancario", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const b0 = await snapshot(db);
      const mk = (name: string, cur: string, purpose: string, opening: string) =>
        asUser(db, s.fin, async () => (await db.query(
          "select public.admin_create_bank_account($1, 'Banco Test', 'ES', $2, $3, 'APRADA', '•••• 1', $4) id", [name, cur, purpose, opening])).rows[0].id as string, S);
      await expectError(asUser(db, s.ops, () => db.query("select public.admin_create_bank_account('X cuenta', 'B', 'ES', 'EUR', 'operating', null, null, 0)"), S), "No autorizado");
      await expectError(mk("Pagos EUR", "EUR", "payout", "0"), "son en VES");
      const eur = await mk("Operativa EUR", "EUR", "operating", "1000");
      const eur2 = await mk("Reserva EUR", "EUR", "liquidity", "0");
      const ves = await mk("Pagos VES 2", "VES", "payout", "0");

      await asUser(db, s.fin, () => db.query("select public.admin_record_liquidity_purchase($1, 500, $2, 25000, 'Compra P2P', 'OP-1', null)", [eur, ves]), S);
      expect((await available(db, ves)).available).toBe("25000.00");
      expect((await available(db, eur)).available).toBe("500.00");
      await asUser(db, s.fin, () => db.query("select public.admin_record_transfer($1, $2, 200, 'Reparto', null, null)", [eur, eur2]), S);
      await expectError(asUser(db, s.fin, () => db.query("select public.admin_record_transfer($1, $2, 10, 'x', null, null)", [eur, ves]), S), "misma moneda");

      // Gasto bancario: no puede dejar la cuenta en negativo salvo autorización especial
      const fee = (who: string, amount: string, override: string | null = null) =>
        asUser(db, who, async () => (await db.query(
          "select public.admin_record_movement($1, 'out', 'bank_fee', $2, 'Comisión de mantenimiento', null, null, null, $3) id", [eur, amount, override])).rows[0].id as string, S);
      const f1 = await fee(s.fin, "5");
      await expectError(fee(s.fin, "1000"), "Saldo insuficiente");
      await expectError(fee(s.fin, "1000", "Cargo excepcional autorizado"), "Saldo insuficiente"); // finanzas no tiene la autorización
      await fee(s.sup, "1000", "Cargo excepcional autorizado");
      expect(Number((await available(db, eur)).available)).toBe(-705);

      // Retrocesión: solo una vez y solo de gastos/ajustes manuales
      await asUser(db, s.fin, () => db.query("select public.admin_reverse_movement($1, 'Cargo duplicado del banco')", [f1]), S);
      await expectError(asUser(db, s.fin, () => db.query("select public.admin_reverse_movement($1, 'otra vez más')", [f1]), S), "ya fue retrocedido");
      const purchase = (await db.query("select id from public.treasury_movements where bank_account_id = $1 and kind = 'liquidity_purchase'", [ves])).rows[0].id;
      await expectError(asUser(db, s.fin, () => db.query("select public.admin_reverse_movement($1, 'no permitido')", [purchase]), S), "Solo se retroceden");
      // Los movimientos son inmutables
      await expectError(asUser(db, s.sup, () => db.query("update public.treasury_movements set amount = 1 where id = $1", [f1]), S), /permission denied|inmutable|no se puede/i);

      expect(await delta(db, b0, "1900.EUR")).toBe(500);
      expect(await delta(db, b0, "5000.EUR")).toBe(1000); // 5 + 1000 − 5 retrocedido
      for (const row of await ledgerCheck(db, s.fin)) expect(Number(row.difference)).toBe(0);
    }));

  it("conciliación: cuadra o señala la diferencia y queda registrada", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const acc = await asUser(db, s.fin, async () => (await db.query(
        "select public.admin_create_bank_account('Conc EUR', 'Banco', 'ES', 'EUR', 'operating', null, null, 750) id")).rows[0].id, S);
      const rec = (bal: string) => asUser(db, s.fin, async () => (await db.query(
        "select status, difference, computed_balance from public.admin_record_reconciliation($1, current_date, $2, 'Extracto')", [acc, bal])).rows[0], S);
      expect(await rec("750")).toEqual({ status: "matched", difference: "0.00", computed_balance: "750.00" });
      expect(await rec("740.50")).toEqual({ status: "mismatch", difference: "-9.50", computed_balance: "750.00" });
      await expectError(asUser(db, s.aud, () => db.query("select public.admin_record_reconciliation($1, current_date, 1, null)", [acc]), S), "No autorizado");
      expect((await db.query("select count(*)::int n from public.audit_logs where action = 'treasury.reconciliation' and entity_id = $1", [acc])).rows[0].n).toBe(2);
    }));

  it("rentabilidad por operación descuenta los gastos bancarios imputados", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const id = await s.order();
      await proof(db, s.client, id);
      await go(db, s.ops, id, "payment_under_review");
      await go(db, s.ops, id, "funds_confirmed");
      await go(db, s.ops, id, "pending_payout");
      await payout(db, s, id);
      const eurAcc = (await db.query("select bank_account_id from public.treasury_movements where order_id = $1 and kind = 'client_funds_in'", [id])).rows[0].bank_account_id;
      await asUser(db, s.fin, () => db.query("select public.admin_record_movement($1, 'out', 'bank_fee', 1.20, 'Comisión SEPA entrante', null, null, $2, null)", [eurAcc, id]), S);
      const p = await asUser(db, s.fin, async () => (await db.query("select fee_amount, fx_margin_amount, bank_costs, net_profit from public.order_profitability where order_id = $1", [id])).rows[0], S);
      expect(Number(p.net_profit)).toBeCloseTo(Number(p.fee_amount) + 3.86 - 1.2, 2);
      expect(p.bank_costs).toBe("1.20");
    }));
});

describe("Incidencias", () => {
  it("abrir, anotar, resolver con explicación y cerrar; historial inmutable", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const id = await s.order();
      const inc = await asUser(db, s.ops, async () => (await db.query(
        "select public.admin_open_incident($1, 'high', 'payment', 'Pago duplicado', 'El cliente transfirió dos veces el importe') id", [id])).rows[0].id as string, S);
      await expectError(asUser(db, s.aud, () => db.query("select public.admin_update_incident($1, 'investigating', 'mirando', null)", [inc]), S), "No autorizado");
      const upd = (status: string, note: string | null) => asUser(db, s.ops, () => db.query("select public.admin_update_incident($1, $2, $3, null)", [inc, status, note]), S);
      await upd("investigating", "Revisando con el banco");
      await expectError(upd("closed", null), "Solo se cierra");
      await expectError(upd("resolved", "ok"), "resolución");
      await upd("resolved", "Se devolvió el segundo pago al cliente");
      await upd("closed", null);
      await expectError(upd("investigating", "reabrir"), "cerrada");
      const ev = await db.query("select kind, to_status from public.incident_events where incident_id = $1 order by id", [inc]);
      expect(ev.rows.map((r) => `${r.kind}:${r.to_status ?? ""}`)).toEqual(["opened:open", "status:investigating", "status:resolved", "status:closed"]);
      const row = (await db.query("select user_id, resolved_by from public.incidents where id = $1", [inc])).rows[0];
      expect(row).toEqual({ user_id: s.client, resolved_by: s.ops });
      await expectError(db.query("delete from public.incident_events where incident_id = $1", [inc]), /no se puede|inmutable|not allowed|prohib/i);
    }));
});

describe("Panel y permisos de lectura", () => {
  it("series por día/semana/mes; el cliente no accede; RLS por permiso", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      await s.order();
      const days = await asUser(db, s.ops, async () => (await db.query("select * from public.admin_dashboard_series('day', 7)")).rows, S);
      expect(days).toHaveLength(7);
      expect(days.at(-1).orders).toBeGreaterThanOrEqual(1);
      expect(await asUser(db, s.ops, async () => (await db.query("select * from public.admin_dashboard_series('week', 12)")).rows.length, S)).toBe(12);
      expect(await asUser(db, s.ops, async () => (await db.query("select * from public.admin_dashboard_series('month', 6)")).rows.length, S)).toBe(6);
      await expectError(asUser(db, s.client, () => db.query("select * from public.admin_dashboard_series('day', 7)")), /No autorizado|Operación reservada/);
      // Cliente: sin tesorería ni contabilidad. Operaciones: tesorería sí, contabilidad no.
      expect((await asUser(db, s.client, () => db.query("select id from public.treasury_movements"))).rowCount).toBe(0);
      expect((await asUser(db, s.ops, () => db.query("select id from public.bank_accounts"), S)).rowCount).toBeGreaterThan(0);
      expect((await asUser(db, s.ops, () => db.query("select id from public.ledger_entries"), S)).rowCount).toBe(0);
      expect((await asUser(db, s.ops, () => db.query("select id from public.ledger_entries"))).rowCount).toBe(0); // sin MFA, nada
      await expectError(asUser(db, s.ops, () => db.query("select * from public.admin_ledger_check()"), S), "No autorizado");
    }));
});
