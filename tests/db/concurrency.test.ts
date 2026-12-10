import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthUser, newPool, seedBeneficiary, seedOrder, seedQuote, seedRate } from "./helpers";

/**
 * Pruebas de concurrencia reales: varias conexiones compiten a la vez.
 * Requieren datos confirmados, que se limpian al final (desactivando los triggers
 * de inmutabilidad SOLO en la sesión de limpieza de la prueba).
 */
const pool = newPool();
const cleanup: Array<() => Promise<void>> = [];
afterAll(async () => {
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("set local session_replication_role = replica");
    for (const fn of cleanup.reverse()) await fn.call(db);
    await db.query("commit");
  } finally {
    db.release();
    await pool.end();
  }
});

async function setup() {
  const db = await pool.connect();
  try {
    await db.query("begin");
    const admin = await createAuthUser(db);
    const client = await createAuthUser(db);
    const rate = await seedRate(db, admin.id, "1000", "USD");
    const ben = await seedBeneficiary(db, client.id);
    const q1 = await seedQuote(db, client.id, rate);
    const q2 = await seedQuote(db, client.id, rate);
    const o1 = await seedOrder(db, client.id, q1, ben);
    const o2 = await seedOrder(db, client.id, q2, ben);
    const acc = await db.query(
      `insert into public.bank_accounts (name, bank_name, country, currency, purpose, opening_balance)
       values ('Concurrencia VES', 'Test', 'VE', 'VES', 'payout', 150000) returning id`,
    );
    await db.query("commit");
    const ids = { admin: admin.id, client: client.id, rate, ben, q1, q2, o1: o1.id, o2: o2.id, acc: acc.rows[0].id as string };
    cleanup.push(async () => {
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("set local session_replication_role = replica");
        await c.query("delete from public.liquidity_reservations where bank_account_id = $1", [ids.acc]);
        await c.query("delete from public.order_status_history where order_id in ($1, $2)", [ids.o1, ids.o2]);
        await c.query("delete from public.remittance_orders where id in ($1, $2)", [ids.o1, ids.o2]);
        await c.query("delete from public.quotes where user_id = $1", [ids.client]);
        await c.query("delete from public.beneficiary_accounts where beneficiary_id = $1", [ids.ben.beneficiaryId]);
        await c.query("delete from public.beneficiaries where id = $1", [ids.ben.beneficiaryId]);
        await c.query("delete from public.bank_accounts where id = $1", [ids.acc]);
        await c.query("delete from public.commercial_rates where id = $1", [ids.rate.rateId]);
        await c.query("delete from public.fees where id = $1", [ids.rate.feeId]);
        await c.query(
          `delete from public.audit_logs
            where entity_id = any($1) or new_data->>'bank_account_id' = $2 or new_data->>'user_id' = any($3)`,
          [
            [ids.o1, ids.o2, ids.acc, ids.q1, ids.q2, ids.rate.rateId, ids.rate.feeId, ids.ben.beneficiaryId, ids.ben.accountId, ids.admin, ids.client],
            ids.acc,
            [ids.admin, ids.client],
          ],
        );
        await c.query("delete from public.user_profiles where user_id in ($1, $2)", [ids.admin, ids.client]);
        await c.query("delete from public.users where id in ($1, $2)", [ids.admin, ids.client]);
        await c.query("delete from auth.users where id in ($1, $2)", [ids.admin, ids.client]);
        await c.query("commit");
      } finally {
        c.release();
      }
    });
    return ids;
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    db.release();
  }
}

describe("concurrencia", () => {
  let ids: Awaited<ReturnType<typeof setup>>;
  beforeAll(async () => {
    ids = await setup();
  });

  it("dos reservas simultáneas sobre la misma liquidez: solo una puede ganar", async () => {
    const reserve = async (orderId: string) => {
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("insert into public.liquidity_reservations (bank_account_id, order_id, amount) values ($1, $2, 95000)", [ids.acc, orderId]);
        await new Promise((r) => setTimeout(r, 150)); // mantiene el bloqueo para forzar la colisión
        await c.query("commit");
        return "ok";
      } catch (e) {
        await c.query("rollback");
        return (e as Error).message;
      } finally {
        c.release();
      }
    };
    const results = await Promise.all([reserve(ids.o1), reserve(ids.o2)]);
    expect(results.filter((r) => r === "ok")).toHaveLength(1);
    expect(results.find((r) => r !== "ok")).toMatch(/Liquidez insuficiente/);
    const { rows } = await pool.query("select reserved, available from app.bank_account_balance($1)", [ids.acc]);
    expect(rows[0]).toEqual({ reserved: "95000.00", available: "55000.00" });
  });

  it("la misma cotización aceptada en paralelo genera una sola orden", async () => {
    const { rows } = await pool.query(
      `insert into public.quotes (user_id, commercial_rate_id, fee_id, source_currency, send_amount, fee_amount, net_amount,
         rate_applied, margin_percent, receive_amount_ves, expires_at)
       values ($1, $2, $3, 'USD', 100, 5, 95, 1000, 3, 95000, now() + interval '10 minutes') returning id`,
      [ids.client, ids.rate.rateId, ids.rate.feeId],
    );
    const quoteId = rows[0].id as string;
    const createOrder = async () => {
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("update public.quotes set status = 'accepted', accepted_at = now() where id = $1 and status = 'issued'", [quoteId]);
        const o = await seedOrder(c, ids.client, quoteId, ids.ben);
        await new Promise((r) => setTimeout(r, 100));
        await c.query("commit");
        return o.id;
      } catch (e) {
        await c.query("rollback");
        return `error: ${(e as Error).message}`;
      } finally {
        c.release();
      }
    };
    const results = await Promise.all([createOrder(), createOrder(), createOrder()]);
    const ok = results.filter((r) => !r.startsWith("error"));
    expect(ok).toHaveLength(1);
    cleanup.push(async () => {
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("set local session_replication_role = replica");
        await c.query("delete from public.order_status_history where order_id = $1", [ok[0]]);
        await c.query("delete from public.remittance_orders where id = $1", [ok[0]]);
        await c.query("delete from public.audit_logs where entity_id = any($1)", [[ok[0], quoteId]]);
        await c.query("commit");
      } finally {
        c.release();
      }
    });
  });
  it("create_order_from_quote en paralelo (doble clic real): una sola orden, misma respuesta", async () => {
    // Cliente propio (los de setup ya tienen órdenes abiertas hasta el límite)
    const sc = await pool.connect();
    let me: { id: string };
    let ben: { beneficiaryId: string; accountId: string };
    try {
      await sc.query("begin");
      me = await createAuthUser(sc);
      ben = await seedBeneficiary(sc, me.id);
      await sc.query("update public.users set kyc_status = 'approved' where id = $1", [me.id]);
      await sc.query("commit");
    } finally {
      sc.release();
    }
    const { rows } = await pool.query(
      `insert into public.quotes (user_id, commercial_rate_id, fee_id, source_currency, send_amount, fee_amount, net_amount,
         rate_applied, margin_percent, receive_amount_ves, expires_at)
       values ($1, $2, $3, 'USD', 100, 5, 95, 1000, 3, 95000, now() + interval '10 minutes') returning id`,
      [me.id, ids.rate.rateId, ids.rate.feeId],
    );
    const quoteId = rows[0].id as string;
    const accept = async () => {
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("set local role authenticated");
        await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: me.id, role: "authenticated" })]);
        const r = await c.query("select public.create_order_from_quote($1, $2) id", [quoteId, ben.beneficiaryId]);
        await new Promise((res) => setTimeout(res, 100));
        await c.query("commit");
        return r.rows[0].id as string;
      } catch (e) {
        await c.query("rollback");
        return `error: ${(e as Error).message}`;
      } finally {
        c.release();
      }
    };
    const results = await Promise.all([accept(), accept(), accept()]);
    expect(results.every((r) => !r.startsWith("error")), results.join(" | ")).toBe(true);
    expect(new Set(results).size).toBe(1);
    const { rows: n } = await pool.query("select count(*)::int c from public.remittance_orders where quote_id = $1", [quoteId]);
    expect(n[0].c).toBe(1);
    cleanup.push(async () => {
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("set local session_replication_role = replica");
        await c.query("delete from public.notifications where order_id = $1", [results[0]]);
        await c.query("delete from public.order_status_history where order_id = $1", [results[0]]);
        await c.query("delete from public.remittance_orders where id = $1", [results[0]]);
        await c.query("delete from public.quotes where id = $1", [quoteId]);
        await c.query("delete from public.beneficiary_accounts where beneficiary_id = $1", [ben.beneficiaryId]);
        await c.query("delete from public.beneficiaries where id = $1", [ben.beneficiaryId]);
        await c.query(
          "delete from public.audit_logs where entity_id = any($1) or new_data->>'user_id' = $2",
          [[results[0], quoteId, ben.beneficiaryId, ben.accountId, me.id], me.id],
        );
        await c.query("delete from public.user_profiles where user_id = $1", [me.id]);
        await c.query("delete from public.users where id = $1", [me.id]);
        await c.query("delete from auth.users where id = $1", [me.id]);
        await c.query("commit");
      } finally {
        c.release();
      }
    });
  });
  it("la misma clave de idempotencia enviada en paralelo crea una sola cotización", async () => {
    const key = `par${Date.now()}abcdefghijkl`;
    const quote = async () => {
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("set local role authenticated");
        await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: ids.client, role: "authenticated" })]);
        const r = await c.query("select id from public.create_quote('USD', 100, $1)", [key]);
        await new Promise((res) => setTimeout(res, 100));
        await c.query("commit");
        return r.rows[0].id as string;
      } catch (e) {
        await c.query("rollback");
        return `error: ${(e as Error).message}`;
      } finally {
        c.release();
      }
    };
    const results = await Promise.all([quote(), quote(), quote()]);
    expect(results.every((r) => !r.startsWith("error"))).toBe(true);
    expect(new Set(results).size).toBe(1);
    const { rows } = await pool.query("select count(*)::int c from public.quotes where user_id = $1 and idempotency_key = $2", [ids.client, key]);
    expect(rows[0].c).toBe(1);
  });
});
