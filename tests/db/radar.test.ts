import { afterAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { asUser, createAuthUser, expectError, inRollback, makeStaff, newPool, seedRate } from "./helpers";

const pool = newPool();
afterAll(() => pool.end());

async function staff(db: pg.PoolClient, role: string) {
  const u = await createAuthUser(db);
  await makeStaff(db, u.id, role);
  return u.id;
}
const as = <T>(db: pg.PoolClient, id: string, fn: () => Promise<T>) => asUser(db, id, fn, { aal: "aal2" });
const market = async (db: pg.PoolClient, fiat: string, side: string) =>
  (await db.query("select id from public.radar_markets where fiat = $1 and trade_type = $2", [fiat, side])).rows[0].id as number;

async function corridor(db: pg.PoolClient, adminId: string, mode = "semiautomatic") {
  const p = {
    name: "EUR a VES", kind: "corridor", market_id: await market(db, "VES", "SELL"), source_market_id: await market(db, "EUR", "BUY"),
    metric: "median", top_n: 10, margin_percent: "2", fixed_margin: "0", adjustment: "0", rounding_step: "0.01",
    rounding_mode: "house", min_price: "", max_price: "", mode, manual_price: "", is_enabled: true,
  };
  return as(db, adminId, async () => (await db.query("select public.admin_radar_save_rule($1) id", [p])).rows[0].id as string);
}
const propose = (db: pg.PoolClient, rule: string, price: number, at = "now()") =>
  db.query(`select public.system_radar_rule_result($1, 1176, $2, ${at}, '{}')`, [rule, price]);
const open = async (db: pg.PoolClient, rule: string) =>
  (await db.query("select id, price::float, status from public.radar_proposals where rule_id = $1 and status in ('current','pending')", [rule])).rows;
const rates = async (db: pg.PoolClient) =>
  (await db.query("select status, count(*)::int n from public.commercial_rates group by 1")).rows;

describe("Radar P2P · permisos", () => {
  it("anónimo y cliente no ven ni escriben nada", () =>
    inRollback(pool, async (db) => {
      await expectError(asUser(db, null, () => db.query("select * from public.radar_markets")), "permission denied");
      const c = await createAuthUser(db);
      expect((await as(db, c.id, () => db.query("select * from public.radar_markets"))).rows).toHaveLength(0);
      await expectError(as(db, c.id, () => db.query("select public.admin_radar_log_refresh()")), "No autorizado");
      await expectError(as(db, c.id, () => db.query("update public.radar_markets set is_enabled = false")), "permission denied");
      await expectError(as(db, c.id, () => db.query("select public.system_radar_record(1::smallint, true, '{}', '[]', null)")), "permission denied");
    }));

  it("el auditor ve pero no modifica; finanzas sí; sin MFA nada", () =>
    inRollback(pool, async (db) => {
      const aud = await staff(db, "auditor");
      const fin = await staff(db, "finance_admin");
      expect((await as(db, aud, () => db.query("select * from public.radar_markets"))).rows.length).toBeGreaterThan(0);
      await expectError(as(db, aud, () => db.query("select public.admin_radar_set_thresholds(1, 2, 3)")), "No autorizado");
      await expectError(corridor(db, aud), "No autorizado");
      await as(db, fin, () => db.query("select public.admin_radar_set_thresholds(1, 2, 3)"));
      expect((await asUser(db, fin, () => db.query("select * from public.radar_markets"))).rows).toHaveLength(0);
    }));
});

describe("Radar P2P · propuestas y tasas", () => {
  it("calcular no publica: aprobar crea un borrador, deja la tasa activa igual y queda auditado", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db, "finance_admin");
      const { feeId, rateId } = await seedRate(db, fin, "1100");
      const before = await rates(db);
      const rule = await corridor(db, fin, "automatic");
      await propose(db, rule, 1152.48);
      expect(await rates(db)).toEqual(before); // ni siquiera en modo automático
      const [p] = await open(db, rule);
      expect(p.status).toBe("current");
      const id = (await as(db, fin, () => db.query("select public.admin_radar_decide_proposal($1, true, $2, 'ok') id", [p.id, feeId]))).rows[0].id;
      const draft = (await db.query("select status, rate::float, source_currency from public.commercial_rates where id = $1", [id])).rows[0];
      expect(draft).toEqual({ status: "draft", rate: 1152.48, source_currency: "EUR" });
      expect((await db.query("select status from public.commercial_rates where id = $1", [rateId])).rows[0].status).toBe("active");
      const log = await db.query("select actor_id from public.audit_logs where action = 'radar.proposal_approved'");
      expect(log.rows[0].actor_id).toBe(fin);
      // La misma cifra ya decidida no vuelve a pedirse; otra sí
      await propose(db, rule, 1152.48);
      expect(await open(db, rule)).toHaveLength(0);
      await propose(db, rule, 1160);
      expect(await open(db, rule)).toHaveLength(1);
    }));

  it("no se aprueba con datos antiguos ni sin permiso de tasas", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db, "finance_admin");
      const aud = await staff(db, "auditor");
      const { feeId } = await seedRate(db, fin);
      const rule = await corridor(db, fin);
      await propose(db, rule, 1150, "now() - interval '2 hours'");
      const [p] = await open(db, rule);
      expect(p.status).toBe("pending");
      await expectError(as(db, fin, () => db.query("select public.admin_radar_decide_proposal($1, true, $2, '')", [p.id, feeId])), "desactualizado");
      await expectError(as(db, aud, () => db.query("select public.admin_radar_decide_proposal($1, false, null, '')", [p.id])), "No autorizado");
      await as(db, fin, () => db.query("select public.admin_radar_decide_proposal($1, false, null, 'no')", [p.id]));
      await expectError(as(db, fin, () => db.query("select public.admin_radar_decide_proposal($1, true, $2, '')", [p.id, feeId])), "ya no está abierta");
    }));

  it("registra consultas y errores, agrega el historial y no duplica alertas", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db, "finance_admin");
      const id = await market(db, "VES", "BUY");
      const ads = JSON.stringify([{ ad_no: "1", advertiser: "a", is_merchant: true, price: 1088, available: 10, min_amount: 1,
        max_amount: 2, payment_methods: ["Banesco"], month_orders: 30, finish_rate: 1, positive_rate: 1, qualified: true, reasons: [] }]);
      await db.query("select public.system_radar_record($1::smallint, true, $2, $3, null)", [id, { total: 1, qualified: 1, best: "1088", median: "1088" }, ads]);
      await db.query("select public.system_radar_record($1::smallint, false, null, '[]', 'HTTP 503')", [id]);
      const m = (await db.query("select last_error, last_success_at is not null ok from public.radar_markets where id = $1", [id])).rows[0];
      expect(m).toEqual({ last_error: "HTTP 503", ok: true });
      const h = await as(db, fin, () => db.query("select best::float from public.admin_radar_history($1::smallint[], now() - interval '1 day', now() + interval '1 minute', 15)", [[id]]));
      expect(h.rows).toEqual([{ best: 1088 }]);
      for (const msg of ["uno", "dos"]) await db.query("select public.system_radar_alert('connection', $1::smallint, null, true, 'critical', $2)", [id, msg]);
      expect((await db.query("select message from public.radar_alerts where resolved_at is null")).rows).toEqual([{ message: "dos" }]);
      await db.query("select public.system_radar_alert('connection', $1::smallint, null, false, 'critical', '')", [id]);
      expect((await db.query("select 1 from public.radar_alerts where resolved_at is null")).rows).toHaveLength(0);
    }));
});
