import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { asUser, createAuthUser, expectError, inRollback, makeStaff, newPool } from "./helpers";

const pool = newPool();
afterAll(() => pool.end());

const ENC = () => `v1.${randomBytes(6).toString("base64")}.${randomBytes(6).toString("base64")}.${randomBytes(6).toString("base64")}`;
const HASH = () => randomBytes(32).toString("hex");
const KEY = () => randomUUID().replaceAll("-", "");

async function staff(db: pg.PoolClient, role = "finance_admin") {
  const s = await createAuthUser(db);
  await makeStaff(db, s.id, role);
  return s.id;
}

/** Comisión + tasa en borrador creadas y activadas por un administrador con MFA */
async function activeRate(db: pg.PoolClient, adminId: string, rate = "1000", currency = "EUR") {
  return asUser(
    db,
    adminId,
    async () => {
      const fee = await db.query(
        "select public.admin_create_fee('Estándar', $1, 2, 1.5, 3, 50, 20, 3000) id",
        [currency],
      );
      const r = await db.query("select public.admin_create_rate($1, $2, null, null, null, $3, 'test') id", [
        currency,
        rate,
        fee.rows[0].id,
      ]);
      await db.query("select public.admin_activate_rate($1, true)", [r.rows[0].id]);
      return { feeId: fee.rows[0].id as string, rateId: r.rows[0].id as string };
    },
    { aal: "aal2" },
  );
}

async function createBen(db: pg.PoolClient, userId: string, accountHash = HASH()) {
  return asUser(db, userId, async () => {
    const r = await db.query(
      `select public.create_beneficiary('María', 'Pérez', 'Mamá', 'V', $1, $2, '5678',
         'bank_transfer', '0134', 'corriente', $3, $4, '1234', null) id`,
      [ENC(), HASH(), ENC(), accountHash],
    );
    return r.rows[0].id as string;
  });
}

describe("Perfil y verificación de identidad", () => {
  it("el cliente actualiza su perfil por RPC y el nombre se bloquea tras enviar la verificación", () =>
    inRollback(pool, async (db) => {
      const a = await createAuthUser(db);
      await asUser(db, a.id, () =>
        db.query("select public.update_my_profile('Ana', 'López', '+34600111222', 'es', 'Calle 1', null, 'Madrid', '28001', 'Madrid', 'es')"),
      );
      const p = await db.query("select first_name, country_of_residence, city from public.user_profiles where user_id = $1", [a.id]);
      expect(p.rows[0]).toEqual({ first_name: "Ana", country_of_residence: "ES", city: "Madrid" });

      await db.query("update public.users set kyc_status = 'pending' where id = $1", [a.id]);
      await expectError(
        asUser(db, a.id, () =>
          db.query("select public.update_my_profile('Otra', 'López', '+34600111222', 'ES', 'Calle 2', null, 'Madrid', '28001', null, 'es')"),
        ),
        "verificado",
      );
      // La dirección sí puede actualizarse manteniendo el nombre
      await asUser(db, a.id, () =>
        db.query("select public.update_my_profile('Ana', 'López', '+34600111222', 'ES', 'Calle 2', null, 'Madrid', '28001', null, 'es')"),
      );
    }));

  it("documento: exige mayoría de edad, formato cifrado y unicidad entre cuentas", () =>
    inRollback(pool, async (db) => {
      const a = await createAuthUser(db);
      const b = await createAuthUser(db);
      const hash = HASH();
      await expectError(
        asUser(db, a.id, () => db.query("select public.update_my_identity_document('passport', 'ES', 'plano', $1, '1234', '1990-01-01')", [hash])),
        "no válidos",
      );
      await expectError(
        asUser(db, a.id, () =>
          db.query("select public.update_my_identity_document('passport', 'ES', $1, $2, '1234', current_date - 365*10)", [ENC(), hash]),
        ),
        "mayor de",
      );
      await asUser(db, a.id, () =>
        db.query("select public.update_my_identity_document('passport', 'ES', $1, $2, '1234', '1990-01-01')", [ENC(), hash]),
      );
      await expectError(
        asUser(db, b.id, () =>
          db.query("select public.update_my_identity_document('passport', 'ES', $1, $2, '1234', '1990-01-01')", [ENC(), hash]),
        ),
        "Contacta con soporte",
      );
    }));

  it("verificación: requiere perfil completo y ficheros propios existentes; revisión con permiso + MFA", () =>
    inRollback(pool, async (db) => {
      const a = await createAuthUser(db);
      const other = await createAuthUser(db);
      const files = (uid: string) => [
        { kind: "document_front", path: `${uid}/kyc/${randomUUID()}.jpg` },
        { kind: "selfie", path: `${uid}/kyc/${randomUUID()}.png` },
      ];
      const f = files(a.id);
      await expectError(asUser(db, a.id, () => db.query("select public.submit_identity_verification($1)", [JSON.stringify(f)])), "Completa tu perfil");

      await asUser(db, a.id, async () => {
        await db.query("select public.update_my_profile('Ana', 'López', '+34600111222', 'ES', 'Calle 1', null, 'Madrid', '28001', null, 'es')");
        await db.query("select public.update_my_identity_document('passport', 'ES', $1, $2, '1234', '1990-01-01')", [ENC(), HASH()]);
      });
      // Fichero que no existe en Storage
      await expectError(asUser(db, a.id, () => db.query("select public.submit_identity_verification($1)", [JSON.stringify(f)])), "no se ha subido");
      // Ruta de otro usuario
      await expectError(
        asUser(db, a.id, () => db.query("select public.submit_identity_verification($1)", [JSON.stringify(files(other.id))])),
        "Fichero no válido",
      );
      for (const file of f) {
        await db.query("insert into storage.objects (bucket_id, name) values ('kyc-documents', $1)", [file.path]);
      }
      const v = await asUser(db, a.id, () => db.query("select public.submit_identity_verification($1) id", [JSON.stringify(f)]));
      const verId = v.rows[0].id as string;
      expect((await db.query("select kyc_status from public.users where id = $1", [a.id])).rows[0].kyc_status).toBe("pending");
      await expectError(asUser(db, a.id, () => db.query("select public.submit_identity_verification($1)", [JSON.stringify(f)])), "en curso");

      // Revisión: el cliente no puede, el personal sin MFA tampoco, finanzas no tiene kyc.review
      await expectError(asUser(db, a.id, () => db.query("select public.admin_review_identity($1, 'approve', null)", [verId])), "No autorizado");
      const ops = await staff(db, "operations_admin");
      const fin = await staff(db, "finance_admin");
      await expectError(asUser(db, ops, () => db.query("select public.admin_review_identity($1, 'approve', null)", [verId])), "No autorizado");
      await expectError(
        asUser(db, fin, () => db.query("select public.admin_review_identity($1, 'approve', null)", [verId]), { aal: "aal2" }),
        "No autorizado",
      );
      await expectError(
        asUser(db, ops, () => db.query("select public.admin_review_identity($1, 'reject', '')", [verId]), { aal: "aal2" }),
        "motivo",
      );
      await asUser(db, ops, () => db.query("select public.admin_review_identity($1, 'approve', null)", [verId]), { aal: "aal2" });
      const u = await db.query("select kyc_status from public.users where id = $1", [a.id]);
      expect(u.rows[0].kyc_status).toBe("approved");
      const n = await db.query("select type from public.notifications where user_id = $1", [a.id]);
      expect(n.rows.map((r) => r.type)).toContain("kyc.approved");
      await expectError(
        asUser(db, ops, () => db.query("select public.admin_review_identity($1, 'reject', 'tarde')", [verId]), { aal: "aal2" }),
        "ya está resuelta",
      );
      const audit = await db.query("select count(*)::int c from public.audit_logs where action = 'kyc.approve' and entity_id = $1", [verId]);
      expect(audit.rows[0].c).toBe(1);
    }));
});

describe("Beneficiarios versionados", () => {
  it("alta, duplicados, cambio de cuenta con doble confirmación e historial", () =>
    inRollback(pool, async (db) => {
      const a = await createAuthUser(db);
      const b = await createAuthUser(db);
      const acctHash = HASH();
      const benId = await createBen(db, a.id, acctHash);
      await expectError(createBen(db, a.id, acctHash), "Ya tienes un beneficiario");
      // Otro cliente no lo ve ni lo modifica
      const seen = await asUser(db, b.id, async () => (await db.query("select count(*)::int c from public.beneficiaries where id = $1", [benId])).rows[0].c);
      expect(seen).toBe(0);
      await expectError(asUser(db, b.id, () => db.query("select public.update_beneficiary_alias($1, 'x')", [benId])), "inexistente");

      const change = (confirmed: boolean, method = "pago_movil") =>
        asUser(db, a.id, () =>
          method === "pago_movil"
            ? db.query("select public.change_beneficiary_account($1, 'pago_movil', '0102', 'pago_movil', null, null, null, '+584141234567', $2) id", [benId, confirmed])
            : db.query("select public.change_beneficiary_account($1, 'bank_transfer', '0134', 'corriente', $2, $3, '1234', null, $4) id", [benId, ENC(), acctHash, confirmed]),
        );
      await expectError(change(false), "confirmar expresamente");
      await expectError(change(true, "bank_transfer"), "iguales a los actuales");
      const v2 = (await change(true)).rows[0].id as string;

      const versions = await db.query(
        "select version, is_current, superseded_by, change_confirmed_at is not null confirmed from public.beneficiary_accounts where beneficiary_id = $1 order by version",
        [benId],
      );
      expect(versions.rows).toEqual([
        { version: 1, is_current: false, superseded_by: v2, confirmed: true },
        { version: 2, is_current: true, superseded_by: null, confirmed: true },
      ]);
      // Los datos bancarios siguen sin poder editarse directamente, ni siquiera por el propietario de la BD
      await expectError(db.query("update public.beneficiary_accounts set bank_code = '0105' where id = $1", [v2]), "nueva versión");
      await expectError(db.query("update public.beneficiaries set first_name = 'Otra' where id = $1", [benId]), "no se modifican");
      await expectError(db.query("delete from public.beneficiaries where id = $1", [benId]), "");

      // Pago Móvil con formato incorrecto
      await expectError(
        asUser(db, a.id, () =>
          db.query("select public.change_beneficiary_account($1, 'pago_movil', '0102', 'pago_movil', null, null, null, '+58212123', true)", [benId]),
        ),
        "Pago Móvil",
      );
      // Archivado
      await asUser(db, a.id, () => db.query("select public.set_beneficiary_archived($1, true)", [benId]));
      await expectError(change(true, "bank_transfer"), "archivado");
    }));

  it("el personal no puede crear beneficiarios en nombre de un cliente", () =>
    inRollback(pool, async (db) => {
      const s = await staff(db, "super_admin");
      await expectError(createBen(db, s), "reservada a clientes");
    }));
});

describe("Tasas comerciales APRADA", () => {
  it("crear y activar exige rates.manage / rates.activate con MFA; la anterior queda sustituida", () =>
    inRollback(pool, async (db) => {
      const ops = await staff(db, "operations_admin");
      const fin = await staff(db, "finance_admin");
      await expectError(
        asUser(db, ops, () => db.query("select public.admin_create_fee('X', 'EUR', 1, 1, 1, null, 10, 100)"), { aal: "aal2" }),
        "No autorizado",
      );
      await expectError(asUser(db, fin, () => db.query("select public.admin_create_fee('X fee', 'EUR', 1, 1, 1, null, 10, 100)")), "No autorizado");

      const r1 = await activeRate(db, fin, "1000");
      // Tasa por referencia − margen: 1100 × (1 − 2 %) = 1078
      const r2 = await asUser(
        db,
        fin,
        async () => {
          const id = (await db.query("select public.admin_create_rate('EUR', null, 1100, 'bcv_eur', 2, $1, null) id", [r1.feeId])).rows[0].id;
          await db.query("select public.admin_activate_rate($1)", [id]);
          return id as string;
        },
        { aal: "aal2" },
      );
      const rows = await db.query("select id, status, rate::text, margin_percent::text from public.commercial_rates where id in ($1, $2)", [r1.rateId, r2]);
      const byId = Object.fromEntries(rows.rows.map((r) => [r.id, r]));
      expect(byId[r1.rateId].status).toBe("superseded");
      expect(byId[r2]).toMatchObject({ status: "active", rate: "1078.00000000", margin_percent: "2.0000" });
      // Una tasa publicada no se edita y no se reactiva
      await expectError(db.query("update public.commercial_rates set rate = 1 where id = $1", [r2]), "no puede modificarse");
      await expectError(asUser(db, fin, () => db.query("select public.admin_activate_rate($1)", [r1.rateId]), { aal: "aal2" }), "borrador o programadas");
    }));

  it("una desviación grande frente a la tasa activa exige confirmación expresa", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db);
      const r1 = await activeRate(db, fin, "1000");
      await asUser(
        db,
        fin,
        async () => {
          const id = (await db.query("select public.admin_create_rate('EUR', 10000, null, null, null, $1, 'error de tecleo') id", [r1.feeId])).rows[0].id;
          await expectError(db.query("select public.admin_activate_rate($1)", [id]), "DEVIATION");
          await db.query("select public.admin_activate_rate($1, true)", [id]);
          const r = await db.query("select deviation_acknowledged from public.commercial_rates where id = $1", [id]);
          expect(r.rows[0].deviation_acknowledged).toBe(true);
        },
        { aal: "aal2" },
      );
    }));

  it("programación: solo se activa al llegar la hora, con la autorización de quien la programó", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db);
      const r1 = await activeRate(db, fin, "1000");
      const id = await asUser(
        db,
        fin,
        async () => {
          const id = (await db.query("select public.admin_create_rate('EUR', 1010, null, null, null, $1, null) id", [r1.feeId])).rows[0].id;
          await expectError(db.query("select public.admin_schedule_rate($1, now())", [id]), "entre 1 minuto");
          await db.query("select public.admin_schedule_rate($1, now() + interval '1 hour')", [id]);
          return id as string;
        },
        { aal: "aal2" },
      );
      expect((await db.query("select app.activate_due_rates() n")).rows[0].n).toBe(0);
      // Simula el paso del tiempo
      await db.query("update public.commercial_rates set scheduled_for = now() - interval '1 second' where id = $1", [id]);
      expect((await db.query("select app.activate_due_rates() n")).rows[0].n).toBe(1);
      const r = await db.query("select status, activated_by from public.commercial_rates where id = $1", [id]);
      expect(r.rows[0]).toEqual({ status: "active", activated_by: fin });
      expect((await db.query("select status from public.commercial_rates where id = $1", [r1.rateId])).rows[0].status).toBe("superseded");
    }));

  it("desactivar la tasa activa deja la moneda sin cotizaciones", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db);
      const client = await createAuthUser(db);
      const r1 = await activeRate(db, fin, "1000");
      await asUser(db, fin, () => db.query("select public.admin_deactivate_rate($1, 'Mercado inestable')", [r1.rateId]), { aal: "aal2" });
      await expectError(asUser(db, client.id, () => db.query("select public.create_quote('EUR', 100, $1)", [KEY()])), "NO_ACTIVE_RATE");
    }));
});

describe("Motor de cotizaciones", () => {
  it("calcula en servidor, congela 10 minutos y no expone margen al cliente", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db);
      const client = await createAuthUser(db);
      await activeRate(db, fin, "1000.5");
      const q = await asUser(db, client.id, async () => (await db.query("select * from public.create_quote('EUR', 200, $1)", [KEY()])).rows[0]);
      // comisión = max(2 + 200×1,5 %, 3) = 5,00 ; neto 195 ; recibe 195 × 1000,5 = 195097,50
      expect(q).toMatchObject({ fee_amount: "5.00", net_amount: "195.00", rate_applied: "1000.50000000", receive_amount_ves: "195097.50", status: "issued" });
      expect(q).not.toHaveProperty("margin_percent");
      expect(q).not.toHaveProperty("reference_rate");
      const secs = (await db.query("select extract(epoch from expires_at - created_at)::int s from public.quotes where id = $1", [q.id])).rows[0].s;
      expect(secs).toBe(600);
      await expectError(
        asUser(db, client.id, () => db.query("select margin_percent from public.quotes where id = $1", [q.id])),
        "permission denied",
      );
      // Comisión máxima: 2 + 3000×1,5 % = 47 → no supera el máximo de 50
      const big = await asUser(db, client.id, async () => (await db.query("select fee_amount::text from public.create_quote('EUR', 3000, $1)", [KEY()])).rows[0]);
      expect(big.fee_amount).toBe("47.00");
    }));

  it("valida límites, decimales e idempotencia (misma clave = misma cotización)", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db);
      const client = await createAuthUser(db);
      await activeRate(db, fin);
      const key = KEY();
      const run = (amount: string, k = key) => asUser(db, client.id, () => db.query("select id from public.create_quote('EUR', $1, $2)", [amount, k]));
      await expectError(run("10", KEY()), "OUT_OF_RANGE");
      await expectError(run("3000.01", KEY()), "OUT_OF_RANGE");
      await expectError(run("100.123", KEY()), "dos decimales");
      await expectError(run("100", "corta"), "idempotencia");
      const first = (await run("100")).rows[0].id;
      const again = (await run("100")).rows[0].id;
      expect(again).toBe(first);
      await expectError(run("150"), "otros datos");
      const c = await db.query("select count(*)::int c from public.quotes where user_id = $1", [client.id]);
      expect(c.rows[0].c).toBe(1);
    }));

  it("una cotización conserva su tasa aunque se active otra, y caduca por proceso de sistema", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db);
      const client = await createAuthUser(db);
      const r1 = await activeRate(db, fin, "1000");
      const q = await asUser(db, client.id, async () => (await db.query("select id, receive_amount_ves::text v from public.create_quote('EUR', 100, $1)", [KEY()])).rows[0]);
      await asUser(
        db,
        fin,
        async () => {
          const id = (await db.query("select public.admin_create_rate('EUR', 1050, null, null, null, $1, null) id", [r1.feeId])).rows[0].id;
          await db.query("select public.admin_activate_rate($1)", [id]);
        },
        { aal: "aal2" },
      );
      const after = await db.query("select receive_amount_ves::text v, rate_applied::text r from public.quotes where id = $1", [q.id]);
      expect(after.rows[0]).toEqual({ v: q.v, r: "1000.00000000" });
      await db.query("alter table public.quotes disable trigger quotes_guard");
      await db.query("update public.quotes set created_at = now() - interval '20 minutes', expires_at = now() - interval '10 minutes' where id = $1", [q.id]);
      await db.query("alter table public.quotes enable trigger quotes_guard");
      expect((await db.query("select app.expire_quotes() n")).rows[0].n).toBeGreaterThanOrEqual(1);
      expect((await db.query("select status from public.quotes where id = $1", [q.id])).rows[0].status).toBe("expired");
    }));

  it("límite antiabuso de cotizaciones por minuto y solo para clientes", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db);
      const client = await createAuthUser(db);
      await activeRate(db, fin);
      for (let i = 0; i < 10; i++) {
        await asUser(db, client.id, () => db.query("select public.create_quote('EUR', 100, $1)", [KEY()]));
      }
      await expectError(asUser(db, client.id, () => db.query("select public.create_quote('EUR', 100, $1)", [KEY()])), "Demasiadas");
      await expectError(asUser(db, fin, () => db.query("select public.create_quote('EUR', 100, $1)", [KEY()]), { aal: "aal2" }), "reservada a clientes");
      await expectError(asUser(db, null, () => db.query("select public.create_quote('EUR', 100, $1)", [KEY()])), "permission denied");
    }));

  it("el cálculo SQL coincide con src/lib/money.ts en casos límite de redondeo", () =>
    inRollback(pool, async (db) => {
      const { computeQuote } = await import("@/lib/money");
      const fin = await staff(db);
      const client = await createAuthUser(db);
      await activeRate(db, fin, "36.12345678");
      const fee = { fixedAmount: "2", percent: "1.5", minFee: "3", maxFee: "50", minSendAmount: "20", maxSendAmount: "3000" };
      for (const amount of ["20", "33.33", "99.99", "133.37", "1234.56", "2999.99"]) {
        const q = await asUser(db, client.id, async () =>
          (await db.query("select fee_amount::text f, receive_amount_ves::text v from public.create_quote('EUR', $1, $2)", [amount, KEY()])).rows[0],
        );
        const ref = computeQuote(amount, "36.12345678", fee);
        expect({ f: q.f, v: q.v }).toEqual({ f: ref.feeAmount.toFixed(2), v: ref.receiveAmountVes.toFixed(2) });
      }
    }));
});
