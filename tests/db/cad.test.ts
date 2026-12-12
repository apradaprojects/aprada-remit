import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { asUser, createAuthUser, expectError, inRollback, newPool } from "./helpers";
import { KEY, activeRate, createBen, staff } from "./fixtures";

const pool = newPool();
afterAll(() => pool.end());
const S = { aal: "aal2" as const };
const SHA = () => randomBytes(32).toString("hex");
const ver = async (db: pg.PoolClient, id: string) =>
  (await db.query("select row_version v from public.remittance_orders where id = $1", [id])).rows[0].v as number;
const go = async (db: pg.PoolClient, who: string, id: string, to: string, reason: string | null = null) =>
  asUser(db, who, async () => db.query("select public.admin_transition_order($1, $2, $3, $4)", [id, to, reason, await ver(db, id)]), S);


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
  expect(rows.map((r) => r.currency)).toContain("CAD");
  for (const r of rows) expect(Number(r.difference)).toBe(0);
  await db.query("set constraints all deferred");
}

describe("Dólar canadiense (CAD)", () => {
  it("CAD es moneda de envío con su propio plan contable", () =>
    inRollback(pool, async (db) => {
      const codes = (await db.query("select code from public.ledger_accounts where currency = 'CAD' order by code")).rows.map((r) => r.code);
      expect(codes).toEqual(expect.arrayContaining(["1000.CAD", "2000.CAD", "4000.CAD", "4010.CAD"]));
      const src = (await db.query("select base_currency, quote_currency from public.exchange_sources where code = 'ref_cad_manual'")).rows[0];
      expect(src).toEqual({ base_currency: "CAD", quote_currency: "VES" });
    }));

  it("ciclo completo CAD → VES: cotización con la tasa CAD, cobro, pago y asientos cuadrados", () =>
    inRollback(pool, async (db) => {
      const sup = await staff(db, "super_admin");
      const client = await createAuthUser(db);
      await db.query("update public.users set kyc_status = 'approved' where id = $1", [client.id]);
      await activeRate(db, sup, "48", "EUR", "50");
      await activeRate(db, sup, "330", "CAD", "340");
      const q = await asUser(db, client.id, async () => (await db.query("select * from public.create_quote('CAD', 100, $1, 'VES')", [KEY()])).rows[0]);
      expect(q.source_currency).toBe("CAD");
      expect(q.rate_applied).toBe("330.00000000");
      // comisión: 2 + 1,5 % de 100 = 3,50 → se convierten 96,50 × 330
      expect(q.fee_amount).toBe("3.50");
      expect(q.receive_amount ?? q.receive_amount_ves).toBe("31845.00");
      const ben = await createBen(db, client.id);
      const id = await asUser(db, client.id, async () => (await db.query("select public.create_order_from_quote($1, $2, 'bank_transfer') id", [q.id, ben])).rows[0].id as string);
      const s = { sup, client: client.id };
      await proofAndConfirm(db, s, id);
      await go(db, sup, id, "pending_payout");
      await registerPayout(db, s, id, "VE-CAD-0001");
      // margen: 96,50 − 31.845 / 340 = 2,84 CAD
      const k = (await db.query("select currency, fee_amount, fx_margin_amount from public.commissions where order_id = $1", [id])).rows[0];
      expect(k).toEqual({ currency: "CAD", fee_amount: "3.50", fx_margin_amount: "2.84" });
      await ledgerOk(db, sup);
      // no se cruza con la tasa de otra moneda
      await expectError(
        asUser(db, client.id, () => db.query("select * from public.create_quote('CAD', 100, $1, 'USDT')", [KEY()])),
        /./,
      );
    }));
});
