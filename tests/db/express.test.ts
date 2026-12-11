import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { asUser, createAuthUser, expectError, inRollback, newPool } from "./helpers";
import { ENC, HASH, KEY, activeRate, createBen, staff } from "./fixtures";

const pool = newPool();
afterAll(() => pool.end());
const DEV = () => randomBytes(32).toString("hex");

async function express(db: pg.PoolClient, meta: Record<string, unknown> = {}, approve = true) {
  const u = await createAuthUser(db, { express: true, phone: `+346${String(randomBytes(4).readUInt32BE() % 100000000).padStart(8, "0")}`, ...meta });
  if (approve) await db.query("update public.users set kyc_status = 'approved' where id = $1", [u.id]);
  return u.id;
}
/** Permite más órdenes pendientes a la vez para aislar el límite exprés del límite general */
async function allowMoreOpenOrders(db: pg.PoolClient) {
  await db.query("update public.platform_settings set value = '10'::jsonb where key = 'max_open_orders_per_client'");
}
async function setup(db: pg.PoolClient) {
  const sup = await staff(db, "super_admin");
  await activeRate(db, sup, "48", "EUR", "50");
  const order = async (user: string, ben: string, amount = "100") => {
    const q = await asUser(db, user, async () => (await db.query("select * from public.create_quote('EUR', $1, $2)", [amount, KEY()])).rows[0]);
    return asUser(db, user, async () => (await db.query("select public.create_order_from_quote($1, $2) id", [q.id, ben])).rows[0].id as string);
  };
  return { sup, order };
}
const alerts = async (db: pg.PoolClient, rule: string, user: string) =>
  (await db.query("select severity from public.risk_alerts where rule = $1 and user_id = $2", [rule, user])).rows;

describe("Envío exprés", () => {
  it("alta exprés: marca, verificación válida 12 meses y estado visible para el cliente", () =>
    inRollback(pool, async (db) => {
      const u = await express(db);
      const { rows: [row] } = await db.query("select is_express, express_started_at, kyc_valid_until from public.users where id = $1", [u]);
      expect(row.is_express).toBe(true);
      const months = (new Date(row.kyc_valid_until).getTime() - Date.now()) / (30.44 * 86400_000);
      expect(months).toBeGreaterThan(11.9);
      expect(months).toBeLessThan(12.1);
      const st = await asUser(db, u, async () => (await db.query("select * from public.my_express_status()")).rows[0]);
      expect(st).toMatchObject({ is_express: true, orders_used: 0, orders_max: 3, beneficiaries_max: 2 });
      // Un registro normal no es exprés ni caduca
      const normal = await createAuthUser(db);
      await db.query("update public.users set kyc_status = 'approved' where id = $1", [normal.id]);
      expect((await db.query("select is_express, kyc_valid_until from public.users where id = $1", [normal.id])).rows[0]).toEqual({ is_express: false, kyc_valid_until: null });
    }));

  it("máximo 3 envíos y 1.000 € por trimestre; por encima, registro completo", () =>
    inRollback(pool, async (db) => {
      const s = await setup(db);
      const u = await express(db);
      const ben = await createBen(db, u);
      await s.order(u, ben, "600");
      await expectError(s.order(u, ben, "450"), "hasta 1000");
      await s.order(u, ben, "200");
      await allowMoreOpenOrders(db);
      await s.order(u, ben, "150");
      await expectError(s.order(u, ben, "20"), "3 envíos por trimestre");
      const st = await asUser(db, u, async () => (await db.query("select * from public.my_express_status()")).rows[0]);
      expect(st.orders_used).toBe(3);
      expect(Number(st.amount_used)).toBe(950);
    }));

  it("las identidades vinculadas (teléfono o dispositivo) comparten el límite y generan alertas", () =>
    inRollback(pool, async (db) => {
      const s = await setup(db);
      const phone = `+346${String(randomBytes(4).readUInt32BE() % 100000000).padStart(8, "0")}`;
      const a = await express(db, { phone });
      const b = await express(db, { phone });
      expect(await alerts(db, "shared_phone", b)).toEqual([{ severity: "medium" }]);
      const benA = await createBen(db, a);
      const benB = await createBen(db, b);
      await s.order(a, benA, "900");
      await expectError(s.order(b, benB, "200"), "te quedan 100");

      // Dispositivo compartido entre dos exprés sin otro vínculo
      const c = await express(db);
      const d = await express(db);
      const dev = DEV();
      await db.query("select public.system_register_device($1, $2)", [c, dev]);
      await db.query("select public.system_register_device($1, $2)", [d, dev]);
      expect(await alerts(db, "shared_device", d)).toEqual([{ severity: "medium" }]);
      const benC = await createBen(db, c);
      const benD = await createBen(db, d);
      await s.order(c, benC, "800");
      await expectError(s.order(d, benD, "300"), "EXPRESS_LIMIT");
    }));

  it("verificación caducada: no puede enviar hasta volver a verificarse", () =>
    inRollback(pool, async (db) => {
      const s = await setup(db);
      const u = await express(db);
      const ben = await createBen(db, u);
      await db.query("update public.users set kyc_valid_until = now() - interval '1 day' where id = $1", [u]);
      await expectError(s.order(u, ben, "50"), "caducado");
    }));

  it("máximo 2 beneficiarios activos", () =>
    inRollback(pool, async (db) => {
      const u = await express(db);
      await createBen(db, u);
      await createBen(db, u);
      await expectError(createBen(db, u), "2 beneficiarios");
    }));

  it("pasar a registro completo: solo el servidor, exige dirección y quita los límites exprés", () =>
    inRollback(pool, async (db) => {
      const u = await express(db);
      // El cliente no puede saltarse el paso de la contraseña llamando a la BD directamente
      await expectError(asUser(db, u, () => db.query("select public.system_complete_express_registration($1)", [u])), "permission denied");
      await expectError(db.query("select public.system_complete_express_registration($1)", [u]), "dirección");
      await db.query("update public.user_profiles set address_line1 = 'Calle 1', city = 'Madrid', postal_code = '28001' where user_id = $1", [u]);
      await db.query("select public.system_complete_express_registration($1)", [u]);
      expect((await db.query("select is_express from public.users where id = $1", [u])).rows[0].is_express).toBe(false);
      expect((await db.query("select count(*)::int n from public.audit_logs where action = 'client.express_upgraded' and entity_id = $1", [u])).rows[0].n).toBe(1);
      await expectError(db.query("select public.system_complete_express_registration($1)", [u]), "ya tiene");
    }));

  it("tarjeta usada por otro cliente: alerta alta", () =>
    inRollback(pool, async (db) => {
      const s = await setup(db);
      await asUser(db, s.sup, () => db.query("select public.admin_create_card_account('Stripe EUR', 'EUR', 0)"), { aal: "aal2" });
      const fp = "Fp" + randomBytes(6).toString("hex");
      const mk = async () => {
        const u = await express(db);
        const ben = await createBen(db, u);
        const q = await asUser(db, u, async () => (await db.query("select * from public.create_quote('EUR', 100, $1)", [KEY()])).rows[0]);
        const id = await asUser(db, u, async () => (await db.query("select public.create_order_from_quote($1, $2, 'card') id", [q.id, ben])).rows[0].id as string);
        const sess = `cs_test_${randomUUID().replaceAll("-", "")}`;
        await db.query("select public.system_register_card_session($1, $2, 100, 'EUR', now() + interval '1 hour', false, $3)", [id, sess, u]);
        return { u, id, sess };
      };
      const x = await mk();
      const y = await mk();
      const reg = async (sess: string) => (await db.query("select public.system_card_fingerprint($1, $2, '4242', 'visa') r", [sess, fp])).rows[0].r;
      const okX = await reg(x.sess);
      expect(okX).toBe("ok");
      expect(await reg(y.sess)).toBe("ok");
      expect(await alerts(db, "shared_card", y.u)).toEqual([{ severity: "high" }]);
      expect(await alerts(db, "shared_card", x.u)).toEqual([]);
      expect(await reg(y.sess)).toBe("already");
    }));

  it("la selfie se marca como borrada tras la decisión y queda auditado (el documento se conserva)", () =>
    inRollback(pool, async (db) => {
      const u = await express(db, {}, false);
      const files = [{ kind: "document_front", path: `${u}/kyc/a.png` }, { kind: "selfie", path: `${u}/kyc/s.png` }];
      const { rows: [v] } = await db.query(
        "insert into public.identity_verifications (user_id, status, metadata) values ($1, 'pending', $2) returning id", [u, JSON.stringify({ files })]);
      expect((await db.query("select public.system_mark_kyc_file_deleted($1, $2) r", [v.id, files[1].path])).rows[0].r).toBe(false); // aún pendiente
      await db.query("update public.identity_verifications set status = 'approved', reviewed_at = now() where id = $1", [v.id]);
      expect((await db.query("select public.system_mark_kyc_file_deleted($1, $2) r", [v.id, files[1].path])).rows[0].r).toBe(true);
      const meta = (await db.query("select metadata from public.identity_verifications where id = $1", [v.id])).rows[0].metadata;
      expect(meta.files[0]).toEqual(files[0]);
      expect(meta.files[1].kind).toBe("selfie");
      expect(meta.files[1].path).toBeUndefined();
      expect(meta.files[1].deleted_at).toBeTruthy();
      expect((await db.query("select count(*)::int n from public.audit_logs where action = 'kyc.file_deleted' and entity_id = $1", [v.id])).rows[0].n).toBe(1);
    }));

  it("las funciones del servidor no las ejecuta un cliente", () =>
    inRollback(pool, async (db) => {
      const u = await express(db);
      await expectError(asUser(db, u, () => db.query("select public.system_register_device($1, $2)", [u, DEV()])), "permission denied");
      await expectError(asUser(db, u, () => db.query("select public.system_card_fingerprint('cs_test_x', 'abcdefgh', '4242', 'visa')")), "permission denied");
      await expectError(asUser(db, u, () => db.query("select public.system_mark_kyc_file_deleted(gen_random_uuid(), 'x')")), "permission denied");
    }));
});

void ENC;
void HASH;
