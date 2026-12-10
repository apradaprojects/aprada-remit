import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { asUser, createAuthUser, makeStaff } from "./helpers";

export const ENC = () => `v1.${randomBytes(6).toString("base64")}.${randomBytes(6).toString("base64")}.${randomBytes(6).toString("base64")}`;
export const HASH = () => randomBytes(32).toString("hex");
export const KEY = () => randomUUID().replaceAll("-", "");

export async function staff(db: pg.PoolClient, role = "finance_admin") {
  const s = await createAuthUser(db);
  await makeStaff(db, s.id, role);
  return s.id;
}

/** Comisión + tasa en borrador creadas y activadas por un administrador con MFA */
export async function activeRate(db: pg.PoolClient, adminId: string, rate = "1000", currency = "EUR", reference: string | null = null) {
  return asUser(
    db,
    adminId,
    async () => {
      const fee = await db.query(
        "select public.admin_create_fee('Estándar', $1, 2, 1.5, 3, 50, 20, 3000) id",
        [currency],
      );
      const r = await db.query("select public.admin_create_rate($1, $2, $4, null, null, $3, 'test') id", [
        currency,
        rate,
        fee.rows[0].id,
        reference,
      ]);
      await db.query("select public.admin_activate_rate($1, true)", [r.rows[0].id]);
      return { feeId: fee.rows[0].id as string, rateId: r.rows[0].id as string };
    },
    { aal: "aal2" },
  );
}

export async function createBen(db: pg.PoolClient, userId: string, accountHash = HASH()) {
  return asUser(db, userId, async () => {
    const r = await db.query(
      `select public.create_beneficiary('María', 'Pérez', 'Mamá', 'V', $1, $2, '5678',
         'bank_transfer', '0134', 'corriente', $3, $4, '1234', null) id`,
      [ENC(), HASH(), ENC(), accountHash],
    );
    return r.rows[0].id as string;
  });
}

