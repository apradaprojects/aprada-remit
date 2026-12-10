import { randomUUID } from "node:crypto";
import pg from "pg";

export const DB_URL = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

export function newPool() {
  return new pg.Pool({ connectionString: DB_URL, max: 6 });
}

/** Crea un usuario en auth.users (dispara el alta de public.users + user_profiles). */
export async function createAuthUser(db: pg.PoolClient | pg.Pool, meta: Record<string, unknown> = {}) {
  const id = randomUUID();
  const email = `test-${id.slice(0, 8)}@example.test`;
  await db.query(
    `insert into auth.users (id, instance_id, email, aud, role, raw_user_meta_data, created_at, updated_at)
     values ($1, '00000000-0000-0000-0000-000000000000', $2, 'authenticated', 'authenticated', $3, now(), now())`,
    [id, email, JSON.stringify({ first_name: "Test", last_name: "User", ...meta })],
  );
  return { id, email };
}

export async function makeStaff(db: pg.PoolClient | pg.Pool, userId: string, role: string) {
  await db.query(`update public.users set account_type = 'staff' where id = $1`, [userId]);
  await db.query(
    `insert into public.staff_role_assignments (user_id, role_id)
     select $1, id from public.admin_roles where code = $2`,
    [userId, role],
  );
}

/** Ejecuta fn con la identidad de un usuario (como haría PostgREST con su JWT). */
export async function asUser<T>(
  db: pg.PoolClient,
  userId: string | null,
  fn: () => Promise<T>,
  opts: { aal?: "aal1" | "aal2" } = {},
): Promise<T> {
  await db.query("savepoint as_user");
  try {
    if (userId) {
      await db.query("set local role authenticated");
      await db.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: userId, role: "authenticated", aal: opts.aal ?? "aal1" }),
      ]);
    } else {
      await db.query("set local role anon");
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "anon" })]);
    }
    const result = await fn();
    await db.query("reset role");
    await db.query("release savepoint as_user");
    return result;
  } catch (e) {
    await db.query("rollback to savepoint as_user");
    await db.query("reset role");
    throw e;
  }
}

/**
 * Ejecuta un test dentro de una transacción que siempre se revierte (BD limpia).
 * Cada sentencia va en su propio SAVEPOINT para que un error esperado no aborte
 * la transacción completa (así se pueden encadenar comprobaciones).
 */
export async function inRollback(pool: pg.Pool, fn: (db: pg.PoolClient) => Promise<void>) {
  const db = await pool.connect();
  const raw = db.query.bind(db) as (text: string, params?: unknown[]) => Promise<pg.QueryResult>;
  let n = 0;
  const safe = async (text: string, params?: unknown[]) => {
    if (/^\s*(begin|commit|rollback|savepoint|release)/i.test(text)) return raw(text, params);
    const sp = `q${++n}`;
    await raw(`savepoint ${sp}`);
    try {
      const r = await raw(text, params);
      await raw(`release savepoint ${sp}`);
      return r;
    } catch (e) {
      await raw(`rollback to savepoint ${sp}`);
      throw e;
    }
  };
  (db as unknown as { query: typeof safe }).query = safe;
  try {
    await raw("begin");
    await fn(db);
  } finally {
    await raw("rollback");
    (db as unknown as { query: typeof raw }).query = raw;
    db.release();
  }
}

/** Datos financieros mínimos: comisión + tasa activa EUR. */
export async function seedRate(db: pg.PoolClient, adminId: string, rate = "1000", currency = "EUR") {
  // La BD local puede tener ya una tasa activa (p. ej. creada por la E2E): dentro de la
  // transacción de la prueba se retira para respetar "una activa por moneda".
  await db.query(
    "update public.commercial_rates set status = 'superseded', deactivated_at = now() where source_currency = $1 and status = 'active'",
    [currency],
  );
  await db.query("update public.fees set is_active = false where source_currency = $1 and is_active", [currency]);
  const fee = await db.query(
    `insert into public.fees (name, source_currency, fixed_amount, percent, is_active, created_by)
     values ('Test', $1, 5, 0, true, $2) returning id`,
    [currency, adminId],
  );
  const cr = await db.query(
    `insert into public.commercial_rates (source_currency, rate, margin_percent, fee_id, status, activated_at, activated_by, created_by)
     values ($1, $2, 3, $3, 'active', now(), $4, $4) returning id`,
    [currency, rate, fee.rows[0].id, adminId],
  );
  return { feeId: fee.rows[0].id as string, rateId: cr.rows[0].id as string };
}

export async function seedQuote(
  db: pg.PoolClient,
  userId: string,
  rate: { feeId: string; rateId: string },
  opts: { expiresInSeconds?: number } = {},
) {
  const q = await db.query(
    `insert into public.quotes (user_id, commercial_rate_id, fee_id, source_currency, send_amount, fee_amount,
        net_amount, rate_applied, margin_percent, receive_amount_ves, created_at, expires_at)
     values ($1, $2, $3, 'EUR', 100, 5, 95, 1000, 3, 95000, now() - interval '15 minutes',
             now() + make_interval(secs => $4)) returning id`,
    [userId, rate.rateId, rate.feeId, opts.expiresInSeconds ?? 600],
  );
  return q.rows[0].id as string;
}

export async function seedBeneficiary(db: pg.PoolClient, userId: string) {
  const b = await db.query(
    `insert into public.beneficiaries (user_id, first_name, last_name, document_type, document_last4)
     values ($1, 'María', 'Pérez', 'V', '5678') returning id`,
    [userId],
  );
  const a = await db.query(
    `insert into public.beneficiary_accounts (beneficiary_id, version, payout_method, bank_code, account_type,
        account_number_enc, account_number_hash, account_last4, holder_document_type, holder_document_enc, created_by)
     values ($1, 1, 'bank_transfer', '0134', 'corriente', 'v1.x.y.z', 'hash', '1234', 'V', 'v1.a.b.c', $2) returning id`,
    [b.rows[0].id, userId],
  );
  return { beneficiaryId: b.rows[0].id as string, accountId: a.rows[0].id as string };
}

export async function seedOrder(db: pg.PoolClient, userId: string, quoteId: string, ben: { beneficiaryId: string; accountId: string }) {
  const o = await db.query(
    `insert into public.remittance_orders (user_id, quote_id, beneficiary_id, beneficiary_account_id, beneficiary_snapshot,
        source_currency, send_amount, fee_amount, net_amount, rate_applied, receive_amount_ves, payment_due_at)
     values ($1, $2, $3, $4, '{"name":"María Pérez","bank":"0134","account":"•••• 1234"}', 'EUR', 100, 5, 95, 1000, 95000,
             now() + interval '2 hours') returning id, reference`,
    [userId, quoteId, ben.beneficiaryId, ben.accountId],
  );
  return o.rows[0] as { id: string; reference: string };
}

export async function expectError(p: Promise<unknown>, match: RegExp | string) {
  try {
    await p;
  } catch (e) {
    const msg = (e as Error).message;
    if (typeof match === "string" ? !msg.includes(match) : !match.test(msg)) {
      throw new Error(`Error inesperado: "${msg}" (se esperaba ${match})`);
    }
    return;
  }
  throw new Error(`Se esperaba un error que contuviera ${match}`);
}
