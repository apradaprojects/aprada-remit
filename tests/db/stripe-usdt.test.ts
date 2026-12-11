import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { asUser, createAuthUser, expectError, inRollback, newPool } from "./helpers";
import { ENC, HASH, KEY, activeRate, createBen, staff } from "./fixtures";

const pool = newPool();
afterAll(() => pool.end());
const S = { aal: "aal2" as const };
const SHA = () => randomBytes(32).toString("hex");
const TX = () => randomBytes(32).toString("hex");
const ver = async (db: pg.PoolClient, id: string) =>
  (await db.query("select row_version v from public.remittance_orders where id = $1", [id])).rows[0].v as number;
const go = async (db: pg.PoolClient, who: string, id: string, to: string, reason: string | null = null) =>
  asUser(db, who, async () => db.query("select public.admin_transition_order($1, $2, $3, $4)", [id, to, reason, await ver(db, id)]), S);

/** Ejecuta como el servidor con la clave secreta (rol service_role). */
async function asService<T>(db: pg.PoolClient, fn: () => Promise<T>): Promise<T> {
  await db.query("savepoint svc");
  try {
    await db.query("set local role service_role");
    const r = await fn();
    await db.query("reset role");
    await db.query("release savepoint svc");
    return r;
  } catch (e) {
    await db.query("rollback to savepoint svc");
    await db.query("reset role");
    throw e;
  }
}

async function usdtRate(db: pg.PoolClient, admin: string, rate = "1.05", reference: string | null = "1.08") {
  return asUser(db, admin, async () => {
    const fee = await db.query("select public.admin_create_fee('USDT estándar', 'EUR', 2, 1, 2, 50, 20, 3000, 'USDT') id");
    const r = await db.query("select public.admin_create_rate('EUR', $1, $2, null, null, $3, 'test', 'USDT') id", [rate, reference, fee.rows[0].id]);
    await db.query("select public.admin_activate_rate($1, true)", [r.rows[0].id]);
    return r.rows[0].id as string;
  }, S);
}

async function walletBen(db: pg.PoolClient, userId: string, network = "TRON", hash = HASH()) {
  const hint = network === "TRON" ? "TQ7xAb…9aB2" : "0xAbCd…12eF";
  return asUser(db, userId, async () => (await db.query(
    `select public.create_beneficiary('José', 'Gómez', null, 'V', $1, $2, '4321', 'crypto_wallet', null, null, null, null, null, null,
       $3, $4, $5, $6) id`, [ENC(), HASH(), network, ENC(), hash, hint])).rows[0].id as string);
}

async function scenario(db: pg.PoolClient) {
  const sup = await staff(db, "super_admin");
  const client = await createAuthUser(db);
  await db.query("update public.users set kyc_status = 'approved' where id = $1", [client.id]);
  await activeRate(db, sup, "48", "EUR", "50");
  await usdtRate(db, sup);
  const quote = async (payout: "VES" | "USDT", amount = "100") =>
    asUser(db, client.id, async () => (await db.query("select * from public.create_quote('EUR', $1, $2, $3)", [amount, KEY(), payout])).rows[0]);
  const order = async (payout: "VES" | "USDT", benId: string, method = "bank_transfer", amount = "100") => {
    const q = await quote(payout, amount);
    return asUser(db, client.id, async () => (await db.query("select public.create_order_from_quote($1, $2, $3) id", [q.id, benId, method])).rows[0].id as string);
  };
  return { sup, client: client.id, quote, order };
}

async function proofAndConfirm(db: pg.PoolClient, s: { sup: string; client: string }, id: string) {
  const path = `${s.client}/orders/${id}/${randomUUID()}.pdf`;
  await db.query("insert into storage.objects (bucket_id, name) values ('payment-proofs', $1)", [path]);
  await asUser(db, s.client, () => db.query("select public.submit_payment_proof($1, $2, 'j.pdf', 'application/pdf', 10, $3)", [id, path, SHA()]));
  await go(db, s.sup, id, "payment_under_review");
  await go(db, s.sup, id, "funds_confirmed");
}

async function registerPayout(db: pg.PoolClient, s: { sup: string; client: string }, id: string, ref: string) {
  const path = `${s.client}/orders/${id}/payout-${randomUUID()}.png`;
  await db.query("insert into storage.objects (bucket_id, name) values ('payout-proofs', $1)", [path]);
  return asUser(db, s.sup, async () =>
    db.query("select public.admin_register_payout($1, $2, $3, 'p.png', 'image/png', 9, $4, $5, now())", [id, await ver(db, id), path, SHA(), ref]), S);
}

async function ledgerOk(db: pg.PoolClient, who: string) {
  await db.query("set constraints all immediate");
  const rows = await asUser(db, who, async () => (await db.query("select currency, difference from public.admin_ledger_check()")).rows, S);
  expect(rows.map((r) => r.currency)).toContain("USDT");
  for (const r of rows) expect(Number(r.difference)).toBe(0);
  await db.query("set constraints all deferred");
}

describe("Cobro en USDT", () => {
  it("el cliente puede leer las columnas nuevas que muestra la app (permisos por columna)", () =>
    inRollback(pool, async (db) => {
      const { rows } = await db.query(`
        select c.tbl, c.col, has_column_privilege('authenticated', format('public.%I', c.tbl), c.col, 'SELECT') ok
          from (values ('quotes', 'payout_currency'), ('quotes', 'receive_amount'),
                       ('remittance_orders', 'payout_currency'), ('remittance_orders', 'payment_method'),
                       ('beneficiary_accounts', 'crypto_network'), ('beneficiary_accounts', 'wallet_address_hint'),
                       ('card_payments', 'status')) c(tbl, col)`);
      for (const r of rows) expect(r.ok, `${r.tbl}.${r.col}`).toBe(true);
      const margin = await db.query("select has_column_privilege('authenticated', 'public.quotes', 'reference_rate', 'SELECT') ok");
      expect(margin.rows[0].ok).toBe(false);
    }));

  it("tasas por par: VES y USDT activas a la vez; la cotización usa la del par pedido", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const active = await db.query(
        "select source_currency, payout_currency, rate from public.commercial_rates where status = 'active' and source_currency = 'EUR' order by payout_currency");
      expect(active.rows.map((r) => `${r.payout_currency}:${Number(r.rate)}`)).toEqual(["VES:48", "USDT:1.05"]);
      const q = await s.quote("USDT");
      // 100 EUR − (2 + 1 %) = 97 EUR × 1,05 = 101,85 USDT
      expect({ fee: q.fee_amount, recv: q.receive_amount, cur: q.payout_currency }).toEqual({ fee: "3.00", recv: "101.85", cur: "USDT" });
      const qv = await s.quote("VES");
      expect(qv.payout_currency).toBe("VES");
      await expectError(asUser(db, s.client, () => db.query("select public.create_quote('EUR', 100, $1, 'USD')", [KEY()])), "Moneda de cobro no válida");
    }));

  it("beneficiario con wallet: datos validados y la moneda debe coincidir con la cotización", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const wallet = await walletBen(db, s.client);
      const bank = await createBen(db, s.client);
      await expectError(asUser(db, s.client, () => db.query(
        `select public.create_beneficiary('A', 'B', null, 'V', $1, $2, '1', 'crypto_wallet', null, null, null, null, null, null,
           'TRON', $3, $4, 'not-a-hint')`, [ENC(), HASH(), ENC(), HASH()])), "wallet USDT no válidos");
      await expectError(asUser(db, s.client, () => db.query(
        `select public.create_beneficiary('A', 'B', null, 'V', $1, $2, '1', 'crypto_wallet', '0134', null, null, null, null, null,
           'TRON', $3, $4, 'TQ7xAb…9aB2')`, [ENC(), HASH(), ENC(), HASH()])), "wallet USDT no válidos");
      await expectError(s.order("VES", wallet), "PAYOUT_MISMATCH");
      await expectError(s.order("USDT", bank), "PAYOUT_MISMATCH");
      // La misma wallet en dos beneficiarios del mismo cliente no se permite
      const h = HASH();
      await walletBen(db, s.client, "TRON", h);
      await expectError(walletBen(db, s.client, "TRON", h), "Ya tienes un beneficiario con esa cuenta");
    }));

  it("ciclo completo USDT: reserva en wallet de la misma red, hash validado, asientos cuadrados", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      await db.query("update public.bank_accounts set is_active = false where currency = 'USDT'");
      const eth = await asUser(db, s.sup, async () => (await db.query("select public.admin_create_crypto_wallet('Wallet ETH', 'ETHEREUM', '0xAbCd…12eF', 1000) id")).rows[0].id, S);
      const ben = await walletBen(db, s.client, "TRON");
      const id = await s.order("USDT", ben);
      await proofAndConfirm(db, s, id);
      // Solo hay saldo en Ethereum y el beneficiario usa TRON: no se aprueba
      await expectError(go(db, s.sup, id, "pending_payout"), "Liquidez USDT (TRON) insuficiente");
      const tron = await asUser(db, s.sup, async () => (await db.query("select public.admin_create_crypto_wallet('Wallet TRON', 'TRON', 'TQ7x…9aB2', 500) id")).rows[0].id, S);
      await go(db, s.sup, id, "pending_payout");
      const res = (await db.query("select bank_account_id, amount from public.liquidity_reservations where order_id = $1", [id])).rows[0];
      expect(res).toEqual({ bank_account_id: tron, amount: "101.85" });
      expect(eth).not.toBe(tron);

      await expectError(registerPayout(db, s, id, "REF-1234"), "Hash de transacción no válido para la red TRON");
      await expectError(registerPayout(db, s, id, "0x" + TX()), "Hash de transacción no válido");
      const hash = TX();
      await registerPayout(db, s, id, hash.toUpperCase());
      const mov = (await db.query("select kind, amount, currency, bank_account_id from public.treasury_movements where order_id = $1 and kind = 'payout_out'", [id])).rows[0];
      expect(mov).toEqual({ kind: "payout_out", amount: "101.85", currency: "USDT", bank_account_id: tron });
      expect((await db.query("select bank_reference from public.payout_proofs where order_id = $1", [id])).rows[0].bank_reference).toBe(hash);
      // margen: 97 − 101,85 / 1,08 = 2,69 EUR
      expect((await db.query("select fx_margin_amount from public.commissions where order_id = $1", [id])).rows[0].fx_margin_amount).toBe("2.69");
      await ledgerOk(db, s.sup);

      // El mismo hash no sirve para otra operación
      const id2 = await s.order("USDT", ben);
      await proofAndConfirm(db, s, id2);
      await go(db, s.sup, id2, "pending_payout");
      await expectError(registerPayout(db, s, id2, hash), "ya está registrado");
    }));

  it("compra de liquidez EUR → USDT y wallets solo por su formulario", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      // Cuenta propia con saldo: la prueba no depende de cuánto quede en las cuentas de la demo
      const eur = await asUser(db, s.sup, async () => (await db.query(
        "select public.admin_create_bank_account('Liquidez EUR test', 'Banco T', 'ES', 'EUR', 'liquidity', null, null, 1000) id")).rows[0].id, S);
      const w = await asUser(db, s.sup, async () => (await db.query("select public.admin_create_crypto_wallet('Wallet W', 'TRON', 'TQ7x…9aB2', 0) id")).rows[0].id, S);
      await asUser(db, s.sup, () => db.query("select public.admin_record_liquidity_purchase($1, 100, $2, 107.5, 'Compra USDT test')", [eur, w]), S);
      expect(Number((await db.query("select current_balance from app.bank_account_balance($1)", [w])).rows[0].current_balance)).toBe(107.5);
      await expectError(asUser(db, s.sup, () => db.query(
        "select public.admin_create_bank_account('Cuenta X', 'Banco Y', 'VE', 'USDT', 'payout', null, null, 0)"), S), "su propio formulario");
      await ledgerOk(db, s.sup);
    }));
});

describe("Pago con tarjeta (Stripe, modo prueba)", () => {
  async function cardScenario(db: pg.PoolClient) {
    const s = await scenario(db);
    await asUser(db, s.sup, () => db.query("select public.admin_create_card_account('Stripe EUR', 'EUR', 0)"), S);
    const ben = await createBen(db, s.client);
    const id = await s.order("VES", ben, "card");
    const session = `cs_test_${randomBytes(12).toString("hex")}`;
    const pi = `pi_${randomBytes(12).toString("hex")}`;
    const prep = await asUser(db, s.client, async () => (await db.query("select public.prepare_card_payment($1) p", [id])).rows[0].p);
    await asService(db, () => db.query("select public.system_register_card_session($1, $2, $3, 'eur', $4, false, $5)",
      [id, session, prep.amount, prep.expires_at, s.client]));
    return { ...s, ben, id, session, pi, prep };
  }
  const completed = (db: pg.PoolClient, c: { session: string; pi: string }, o: { evt?: string; amount?: number; live?: boolean; fee?: number } = {}) =>
    asService(db, async () => (await db.query(
      "select public.system_card_checkout_completed($1, $2, $3, $4, 'eur', 'paid', $5, $6, 'eur') r",
      [o.evt ?? `evt_${randomBytes(12).toString("hex")}`, c.session, c.pi, o.amount ?? 100, o.live ?? false, o.fee ?? 1.75])).rows[0].r as string);

  it("solo el servidor registra eventos; el cliente no puede", () =>
    inRollback(pool, async (db) => {
      const c = await cardScenario(db);
      await expectError(asUser(db, c.client, () => db.query(
        "select public.system_card_checkout_completed('evt_aaaaaaaaaaaa', $1, $2, 100, 'eur', 'paid', false, 0, 'eur')", [c.session, c.pi])), "permission denied");
      await expectError(asUser(db, c.client, () => db.query("insert into public.card_payments (order_id, checkout_session_id, amount, currency, expires_at) values ($1, 'cs_test_xxxxxxxxxxxx', 1, 'EUR', now())", [c.id])), "permission denied");
      expect(c.prep).toMatchObject({ amount: 100, currency: "EUR", open_session_id: null });
    }));

  it("pago confirmado → revisión → fondos confirmados con la comisión de Stripe como gasto", () =>
    inRollback(pool, async (db) => {
      const c = await cardScenario(db);
      // En tarjeta no se sube comprobante
      const path = `${c.client}/orders/${c.id}/${randomUUID()}.pdf`;
      await db.query("insert into storage.objects (bucket_id, name) values ('payment-proofs', $1)", [path]);
      await expectError(asUser(db, c.client, () => db.query("select public.submit_payment_proof($1, $2, 'j.pdf', 'application/pdf', 10, $3)", [c.id, path, SHA()])), "no necesita comprobante");
      // Reutiliza la sesión abierta en lugar de crear otra
      const again = await asUser(db, c.client, async () => (await db.query("select public.prepare_card_payment($1) p", [c.id])).rows[0].p);
      expect(again.open_session_id).toBe(c.session);

      const evt = `evt_${randomBytes(12).toString("hex")}`;
      expect(await completed(db, c, { evt })).toBe("ok");
      expect(await completed(db, c, { evt })).toBe("duplicate");
      expect((await db.query("select status from public.remittance_orders where id = $1", [c.id])).rows[0].status).toBe("payment_under_review");
      await expectError(asUser(db, c.client, () => db.query("select public.prepare_card_payment($1)", [c.id])), "Ya consta un pago");

      await go(db, c.sup, c.id, "funds_confirmed");
      const m = await db.query("select kind, direction, amount from public.treasury_movements where order_id = $1 order by created_at, kind", [c.id]);
      expect(m.rows.map((r) => `${r.kind}:${r.direction}:${r.amount}`).sort()).toEqual(["bank_fee:out:1.75", "client_funds_in:in:100.00"]);
      const p = await asUser(db, c.sup, async () => (await db.query("select bank_costs from public.order_profitability where order_id = $1", [c.id])).rows, S);
      expect(p).toEqual([]); // la rentabilidad aparece al pagar al beneficiario
      await ledgerOk(db, c.sup);

      // El reembolso exige que Stripe confirme la devolución
      await go(db, c.sup, c.id, "refund_pending", "Cliente desiste del envío");
      await expectError(go(db, c.sup, c.id, "refunded"), "Reembolsa primero el cargo en el panel de Stripe");
      expect(await asService(db, async () => (await db.query(
        "select public.system_card_refunded($1, $2, 100, true, false) r", [`evt_${randomBytes(12).toString("hex")}`, c.pi])).rows[0].r)).toBe("ok");
      await go(db, c.sup, c.id, "refunded");
      await ledgerOk(db, c.sup);
    }));

  it("modo real rechazado, importe distinto y contracargo generan alertas que bloquean el pago", () =>
    inRollback(pool, async (db) => {
      const c = await cardScenario(db);
      expect(await completed(db, c, { live: true })).toBe("live_rejected");
      await expectError(asService(db, () => db.query("select public.system_register_card_session($1, 'cs_live_aaaaaaaaaaaaaaaa', 100, 'eur', now() + interval '40 minutes', true, $2)", [c.id, c.client])), "pagos reales");
      await expectError(asService(db, () => db.query("select public.system_register_card_session($1, 'cs_test_bbbbbbbbbbbbbbbb', 99, 'eur', now() + interval '40 minutes', false, $2)", [c.id, c.client])), "no coincide");

      expect(await completed(db, c, { amount: 90 })).toBe("ok_mismatch");
      const alerts = await db.query("select rule, severity from public.risk_alerts where order_id = $1 order by rule", [c.id]);
      expect(alerts.rows).toContainEqual({ rule: "card_amount_mismatch", severity: "high" });

      expect(await asService(db, async () => (await db.query(
        "select public.system_card_dispute($1, $2, 90, 'eur', 'fraudulent', false) r", [`evt_${randomBytes(12).toString("hex")}`, c.pi])).rows[0].r)).toBe("ok");
      expect((await db.query("select status from public.card_payments where payment_intent_id = $1", [c.pi])).rows[0].status).toBe("disputed");
      expect((await db.query("select count(*)::int n from public.incidents where order_id = $1 and category = 'fraud'", [c.id])).rows[0].n).toBe(1);
      await go(db, c.sup, c.id, "funds_confirmed");
      await expectError(go(db, c.sup, c.id, "pending_payout"), /RISK_HOLD|alerta/i);
    }));

  it("cobro en una operación cancelada: alerta e incidencia para devolverlo", () =>
    inRollback(pool, async (db) => {
      const c = await cardScenario(db);
      await asUser(db, c.client, () => db.query("select public.cancel_my_order($1, 'Me equivoqué')", [c.id])).catch(async () => {
        await go(db, c.sup, c.id, "cancelled", "Cancelada para la prueba");
      });
      expect(await completed(db, c)).toBe("ok");
      expect((await db.query("select status from public.remittance_orders where id = $1", [c.id])).rows[0].status).toBe("cancelled");
      expect((await db.query("select count(*)::int n from public.risk_alerts where order_id = $1 and rule = 'card_payment_unexpected'", [c.id])).rows[0].n).toBe(1);
      expect((await db.query("select count(*)::int n from public.incidents where order_id = $1 and category = 'payment'", [c.id])).rows[0].n).toBe(1);
    }));

  it("sin cuenta de tarjeta configurada no se puede elegir tarjeta", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      await db.query("update public.bank_accounts set is_active = false where collection_channel = 'card'");
      const ben = await createBen(db, s.client);
      await expectError(s.order("VES", ben, "card"), "El pago con tarjeta no está disponible");
    }));
});
