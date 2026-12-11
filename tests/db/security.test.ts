import { afterAll, describe, expect, it } from "vitest";
import { asUser, createAuthUser, expectError, inRollback, makeStaff, newPool } from "./helpers";
import { PERMISSIONS } from "@/modules/access/permissions";

const pool = newPool();
afterAll(() => pool.end());

describe("alta de usuarios", () => {
  it("el registro en Auth crea la cuenta de aplicación y el perfil con sus datos", () =>
    inRollback(pool, async (db) => {
      const u = await createAuthUser(db, { first_name: "Ana", last_name: "García", country_of_residence: "es", phone: "+34600111222", terms_accepted: true, privacy_accepted: true, terms_version: "t1" });
      const { rows } = await db.query(
        `select u.account_type, u.kyc_status, p.first_name, p.country_of_residence, p.phone, p.terms_accepted_at is not null as terms
         from public.users u join public.user_profiles p on p.user_id = u.id where u.id = $1`,
        [u.id],
      );
      expect(rows[0]).toMatchObject({ account_type: "client", kyc_status: "not_started", first_name: "Ana", country_of_residence: "ES", phone: "+34600111222", terms: true });
    }));
});

describe("Row Level Security", () => {
  it("un cliente solo ve sus propios datos", () =>
    inRollback(pool, async (db) => {
      const a = await createAuthUser(db);
      const b = await createAuthUser(db);
      const seen = await asUser(db, a.id, async () => (await db.query("select user_id from public.user_profiles")).rows);
      expect(seen.map((r) => r.user_id)).toEqual([a.id]);
      const users = await asUser(db, a.id, async () => (await db.query("select id from public.users where id = $1", [b.id])).rows);
      expect(users).toHaveLength(0);
    }));

  it("el visitante anónimo no accede a ninguna tabla", () =>
    inRollback(pool, async (db) => {
      await expectError(asUser(db, null, () => db.query("select * from public.user_profiles")), "permission denied");
      await expectError(asUser(db, null, () => db.query("select * from public.commercial_rates")), "permission denied");
    }));

  it("un cliente no puede escribir en tablas financieras ni de auditoría", () =>
    inRollback(pool, async (db) => {
      const a = await createAuthUser(db);
      for (const sql of [
        "insert into public.quotes (user_id) values (auth.uid())",
        "insert into public.ledger_entries (transaction_id) values (gen_random_uuid())",
        "update public.users set account_type = 'staff' where id = auth.uid()",
        "insert into public.audit_logs (actor_kind, action) values ('user', 'x')",
        "insert into public.staff_role_assignments (user_id, role_id) values (auth.uid(), 1)",
      ]) {
        await expectError(asUser(db, a.id, () => db.query(sql)), "permission denied");
      }
    }));

  it("el perfil solo se edita mediante RPC (sin UPDATE directo)", () =>
    inRollback(pool, async (db) => {
      const a = await createAuthUser(db);
      await expectError(
        asUser(db, a.id, () => db.query("update public.user_profiles set city = 'Madrid' where user_id = auth.uid()")),
        "permission denied",
      );
      await expectError(
        asUser(db, a.id, () => db.query("update public.user_profiles set document_number_hash = 'x' where user_id = auth.uid()")),
        "permission denied",
      );
    }));

  it("el personal necesita MFA (AAL2) para leer datos administrativos", () =>
    inRollback(pool, async (db) => {
      const s = await createAuthUser(db);
      await makeStaff(db, s.id, "finance_admin");
      const aal1 = await asUser(db, s.id, async () => (await db.query("select count(*)::int c from public.exchange_sources where code !~ '^t_'")).rows[0].c);
      const aal2 = await asUser(db, s.id, async () => (await db.query("select count(*)::int c from public.exchange_sources where code !~ '^t_'")).rows[0].c, { aal: "aal2" });
      expect(aal1).toBe(0);
      expect(aal2).toBe(11); // 10 fuentes iniciales + BCE (Fase 5)
    }));

  it("cada rol ve solo sus módulos: operaciones no ve contabilidad; auditor ve auditoría", () =>
    inRollback(pool, async (db) => {
      const ops = await createAuthUser(db);
      const aud = await createAuthUser(db);
      await makeStaff(db, ops.id, "operations_admin");
      await makeStaff(db, aud.id, "auditor");
      await db.query("insert into public.audit_logs (actor_kind, action) values ('system', 'test.event')");
      const opsLedger = await asUser(db, ops.id, async () => (await db.query("select count(*)::int c from public.ledger_accounts")).rows[0].c, { aal: "aal2" });
      const opsAudit = await asUser(db, ops.id, async () => (await db.query("select count(*)::int c from public.audit_logs")).rows[0].c, { aal: "aal2" });
      const audAudit = await asUser(db, aud.id, async () => (await db.query("select count(*)::int c from public.audit_logs")).rows[0].c, { aal: "aal2" });
      expect(opsLedger).toBe(0);
      expect(opsAudit).toBe(0);
      expect(audAudit).toBeGreaterThan(0);
    }));
});

describe("roles y permisos", () => {
  it("el catálogo de permisos de la BD coincide con el del código", async () => {
    const { rows } = await pool.query("select code from public.admin_permissions order by code");
    expect(rows.map((r) => r.code)).toEqual([...PERMISSIONS].sort());
  });

  it("solo el superadministrador con MFA asigna roles, y queda auditado", () =>
    inRollback(pool, async (db) => {
      const sa = await createAuthUser(db);
      const aud = await createAuthUser(db);
      const target = await createAuthUser(db);
      await makeStaff(db, sa.id, "super_admin");
      await makeStaff(db, aud.id, "auditor");

      await expectError(asUser(db, aud.id, () => db.query("select public.admin_assign_role($1, 'finance_admin')", [target.id]), { aal: "aal2" }), "No autorizado");
      await expectError(asUser(db, sa.id, () => db.query("select public.admin_assign_role($1, 'finance_admin')", [target.id])), "No autorizado");

      await asUser(db, sa.id, () => db.query("select public.admin_assign_role($1, 'finance_admin')", [target.id]), { aal: "aal2" });
      const access = await asUser(db, target.id, async () => (await db.query("select public.my_access() a")).rows[0].a, { aal: "aal2" });
      expect(access.is_staff).toBe(true);
      expect(access.roles).toEqual(["finance_admin"]);
      expect(access.permissions).toContain("rates.activate");
      expect(access.permissions).not.toContain("staff.manage");

      const { rows } = await db.query(
        "select actor_id, actor_kind from public.audit_logs where action = 'staff.role_assigned' and context->>'user_id' = $1",
        [target.id],
      );
      expect(rows[0]).toMatchObject({ actor_id: sa.id, actor_kind: "staff" });
    }));

  it("no se puede revocar al último superadministrador", () =>
    inRollback(pool, async (db) => {
      await db.query("set local session_replication_role = replica"); // aislar de superadmins existentes
      await db.query("update public.staff_role_assignments set revoked_at = now()");
      await db.query("set local session_replication_role = origin");
      const sa = await createAuthUser(db);
      await makeStaff(db, sa.id, "super_admin");
      await expectError(
        asUser(db, sa.id, () => db.query("select public.admin_revoke_role($1, 'super_admin')", [sa.id]), { aal: "aal2" }),
        "último superadministrador",
      );
    }));
});
