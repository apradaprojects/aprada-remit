import type pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { asUser, createAuthUser, expectError, inRollback, newPool } from "./helpers";
import { staff } from "./fixtures";

const pool = newPool();
afterAll(() => pool.end());
const S = { aal: "aal2" as const };

const views = async (db: pg.PoolClient, target: string) =>
  (await db.query("select actor_id, context from public.audit_logs where action = 'client.view_as' and entity_id = $1", [target])).rows;

describe("Vista del cliente (solo lectura, auditada)", () => {
  it("el personal con clients.read la abre y queda registrado con su autor", () =>
    inRollback(pool, async (db) => {
      const ops = await staff(db, "operations_admin");
      const client = await createAuthUser(db);
      const ok = await asUser(db, ops, async () => (await db.query("select public.admin_log_client_view($1, 'Llamada de soporte') ok", [client.id])).rows[0].ok, S);
      expect(ok).toBe(true);
      const rows = await views(db, client.id);
      expect(rows).toHaveLength(1);
      expect(rows[0].actor_id).toBe(ops);
      expect(rows[0].context.reason).toBe("Llamada de soporte");
    }));

  it("sin MFA (AAL1) o sin ser personal se rechaza", () =>
    inRollback(pool, async (db) => {
      const ops = await staff(db, "operations_admin");
      const client = await createAuthUser(db);
      const other = await createAuthUser(db);
      await expectError(asUser(db, ops, () => db.query("select public.admin_log_client_view($1)", [client.id])), "");
      await expectError(asUser(db, other.id, () => db.query("select public.admin_log_client_view($1)", [client.id]), S), "");
      expect(await views(db, client.id)).toHaveLength(0);
    }));

  it("no sirve para personal ni para ids inexistentes", () =>
    inRollback(pool, async (db) => {
      const ops = await staff(db, "operations_admin");
      const fin = await staff(db, "finance_admin");
      const r = await asUser(db, ops, async () => (await db.query("select public.admin_log_client_view($1) a, public.admin_log_client_view(gen_random_uuid()) b", [fin])).rows[0], S);
      expect(r).toEqual({ a: false, b: false });
    }));
});
