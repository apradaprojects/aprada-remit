import type pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { asUser, createAuthUser, expectError, inRollback, newPool } from "./helpers";
import { activeRate, staff } from "./fixtures";

const pool = newPool();
afterAll(() => pool.end());
const S = { aal: "aal2" as const };

const record = (db: pg.PoolClient, who: string, code: string, value: string, at = "now()", note: string | null = null, ack = false) =>
  asUser(db, who, async () =>
    (await db.query(`select public.admin_record_fx_observation($1, $2, ${at}, $3, $4) id`, [code, value, note, ack])).rows[0].id as string, S);

const source = async (db: pg.PoolClient, code: string) =>
  (await db.query("select * from public.exchange_sources where code = $1", [code])).rows[0];

/**
 * Aísla cada prueba de los datos que haya dejado el E2E (dentro de la transacción que se
 * revierte): las fuentes existentes se apartan y se crean copias limpias con el mismo código.
 */
async function isolate(db: pg.PoolClient) {
  await db.query(`update public.exchange_sources set code = code || '_x' || substr(md5(random()::text), 1, 4), is_enabled = false`);
  await db.query(`insert into public.exchange_sources (code, name, kind, base_currency, quote_currency, fetch_method, adapter_key, status,
      reliability_score, refresh_interval_minutes, stale_after_minutes, terms_verified, docs_url, display_order, notes)
    select regexp_replace(code, '_x[0-9a-f]{4}$', ''), name, kind, base_currency, quote_currency, fetch_method, adapter_key,
           case when fetch_method = 'manual' then 'manual'::public.fx_source_status else 'disconnected'::public.fx_source_status end,
           reliability_score, refresh_interval_minutes, case when code like 'bcv_usd_x%' then 1800 else stale_after_minutes end,
           terms_verified, docs_url, display_order, notes
      from public.exchange_sources where code ~ '_x[0-9a-f]{4}$'`);
  await db.query("set local session_replication_role = replica");
  await db.query("delete from public.daily_fx_reports");
  await db.query("set local session_replication_role = origin");
  await db.query(`update public.platform_settings set value = '{"EUR": {"source": "bcv_eur", "margin_percent": 3}, "USD": {"source": "bcv_usd", "margin_percent": 3}, "scenarios": [2, 3, 5]}' where key = 'rate_proposal'`);
  await db.query("update public.platform_settings set value = 'false' where key = 'publication_four_eyes'");
}

const asService = async <T>(db: pg.PoolClient, fn: () => Promise<T>) => {
  await db.query("set local role service_role");
  try {
    return await fn();
  } finally {
    await db.query("reset role");
  }
};

describe("FX CONTROL: observaciones manuales e histórico", () => {
  it("registra la carga con su autor, consolida el día y exige confirmar saltos grandes", () =>
    inRollback(pool, async (db) => {
      await isolate(db);
      const fin = await staff(db, "finance_admin");
      await record(db, fin, "bcv_usd", "100", "now() - interval '2 hours'");
      await record(db, fin, "bcv_usd", "104", "now() - interval '1 hour'");
      const h = (await db.query(
        `select open_value, close_value, min_value, max_value, observation_count from public.exchange_rate_history h
           join public.exchange_sources s on s.id = h.source_id
          where s.code = 'bcv_usd' and rate_date = (now() at time zone 'Europe/Madrid')::date`)).rows[0];
      // Si las dos horas cruzan la medianoche local, cada una queda en su día: comprobar al menos el cierre
      expect(Number(h.close_value)).toBe(104);
      expect(Number(h.max_value)).toBeGreaterThanOrEqual(104);

      const obs = (await db.query(
        "select recorded_by, method from public.exchange_rate_observations o join public.exchange_sources s on s.id = o.source_id where s.code = 'bcv_usd' order by o.id desc limit 1")).rows[0];
      expect(obs).toEqual({ recorded_by: fin, method: "manual" });
      expect((await source(db, "bcv_usd")).status).toBe("manual");

      await expectError(record(db, fin, "bcv_usd", "140"), /JUMP/);
      await record(db, fin, "bcv_usd", "140", "now()", "Devaluación anunciada", true);

      // Auditoría de la carga
      const audit = await db.query("select count(*)::int n from public.audit_logs where action = 'fx.observation_recorded' and actor_id = $1", [fin]);
      expect(audit.rows[0].n).toBe(3);
    }));

  it("valida permisos, fechas, fuente habilitada y nota en fuentes automáticas", () =>
    inRollback(pool, async (db) => {
      await isolate(db);
      const ops = await staff(db, "operations_admin"); // fx.read sin fx.manage
      const fin = await staff(db, "finance_admin");
      await expectError(record(db, ops, "bcv_usd", "100"), /fx\.manage/);
      await expectError(
        asUser(db, fin, () => db.query("select public.admin_record_fx_observation('bcv_usd', 100, now(), null)")), // sin MFA
        /MFA/);
      await expectError(record(db, fin, "bcv_usd", "100", "now() + interval '1 day'"), /30 días/);
      await expectError(record(db, fin, "bcv_usd", "-5"), /no válido/);
      await expectError(record(db, fin, "ecb_eur_usd", "1.08"), /nota/);
      await record(db, fin, "ecb_eur_usd", "1.08", "now()", "API del BCE caída");

      await asUser(db, fin, () => db.query(
        "select public.admin_update_fx_source('okx_p2p', false, 60, 120, 0.7, false, 'Deshabilitada')"), S);
      await expectError(record(db, fin, "okx_p2p", "50"), /deshabilitada/);
    }));

  it("las observaciones son inmutables y el personal sin MFA no ve nada a través del resumen", () =>
    inRollback(pool, async (db) => {
      await isolate(db);
      const fin = await staff(db, "finance_admin");
      const id = await record(db, fin, "bcv_eur", "110");
      await expectError(db.query("update public.exchange_rate_observations set value = 1 where id = $1", [id]), /inmutable|no se puede|not allowed|prohib/i);
      await expectError(db.query("delete from public.exchange_rate_observations where id = $1", [id]), /inmutable|no se puede|not allowed|prohib/i);
      const rows = await asUser(db, fin, async () => (await db.query("select code, last_value, change_percent from public.admin_fx_overview()")).rows, S);
      expect(rows.find((r) => r.code === "bcv_eur")?.last_value).toBe("110.00000000");
      await expectError(asUser(db, fin, () => db.query("select * from public.admin_fx_overview()")), /MFA/);
    }));
});

describe("Consultas automáticas (servidor)", () => {
  it("solo fuentes verificadas y habilitadas; un fallo no toma el valor de otra fuente", () =>
    inRollback(pool, async (db) => {
      await isolate(db);
      const due = await asService(db, async () => (await db.query("select code from public.system_fx_due_sources()")).rows.map((r) => r.code));
      expect(due).toEqual(["ecb_eur_usd", "yadio_cad"]); // las demás son manuales

      await asService(db, () => db.query(
        "select public.system_record_fx_fetch('ecb_eur_usd', true, 1.0850, now() - interval '3 hours', null, '{\"series\":\"EXR.D.USD.EUR.SP00.A\"}', null)"));
      let s = await source(db, "ecb_eur_usd");
      expect(s.status).toBe("available");

      // Repetir la misma publicación no duplica
      await asService(db, () => db.query(
        "select public.system_record_fx_fetch('ecb_eur_usd', true, 1.0850, (select max(observed_at) from public.exchange_rate_observations o join public.exchange_sources s on s.id=o.source_id where s.code='ecb_eur_usd'), null, null, null)"));
      const n = await db.query("select count(*)::int n from public.exchange_rate_observations o join public.exchange_sources s on s.id = o.source_id where s.code = 'ecb_eur_usd' and outcome = 'ok'");
      expect(n.rows[0].n).toBe(1);

      // Fallo: queda el error, el último valor sigue siendo el suyo propio
      await asService(db, () => db.query("select public.system_record_fx_fetch('ecb_eur_usd', false, null, null, null, null, 'HTTP 503')"));
      s = await source(db, "ecb_eur_usd");
      expect(s.status).toBe("error");
      expect(s.last_error).toBe("HTTP 503");

      // Salto anómalo: se registra como error, no como dato
      await asService(db, () => db.query("select public.system_record_fx_fetch('ecb_eur_usd', true, 2.5, now(), null, null, null)"));
      s = await source(db, "ecb_eur_usd");
      expect(s.last_error).toMatch(/anómalo/);
      const last = await db.query("select value from app.fx_latest($1)", [s.id]);
      expect(last.rows[0].value).toBe("1.08500000");

      // Fuente manual: no admite registros automáticos
      await expectError(asService(db, () => db.query("select public.system_record_fx_fetch('bcv_usd', true, 1, now(), null, null, null)")), /no automatizable/);
    }));

  it("las funciones de sistema no son invocables por usuarios autenticados", () =>
    inRollback(pool, async (db) => {
      await isolate(db);
      const fin = await staff(db, "super_admin");
      for (const sql of [
        "select public.system_record_fx_fetch('ecb_eur_usd', true, 1.1, now(), null, null, null)",
        "select public.system_generate_daily_report(current_date)",
        "select public.system_view_publication('aaaaaaaaaaaaaaaaaa', 'x', 'y', 'z')",
        "select public.run_expire_publications()",
      ]) {
        await expectError(asUser(db, fin, () => db.query(sql), S), /permission denied/);
      }
    }));
});

describe("Informe diario", () => {
  it("propone tasas con la referencia fresca, sin activarlas, y es idempotente por fecha", () =>
    inRollback(pool, async (db) => {
      await isolate(db);
      const fin = await staff(db, "finance_admin");
      await activeRate(db, fin, "95", "USD", "100");
      await record(db, fin, "bcv_usd", "100");
      await record(db, fin, "binance_p2p", "130");
      const id = await asUser(db, fin, async () =>
        (await db.query("select public.admin_generate_daily_report((now() at time zone 'Europe/Madrid')::date) id")).rows[0].id, S);
      const r = (await db.query("select * from public.daily_fx_reports where id = $1", [id])).rows[0];
      expect(r.status).toBe("generated");
      expect(Number(r.proposed_rate_usd)).toBe(97); // 100 × (1 − 3 %)
      expect(r.proposed_rate_eur).toBeNull(); // BCV EUR sin datos → no se propone
      expect(r.summary.proposals.EUR.status).toBe("unavailable");
      expect(r.summary.proposals.USD.vs_active_percent).toBe(2.11);
      expect(r.summary.proposals.USD.scenarios.map((x: { rate: number }) => x.rate)).toEqual([98, 97, 95]);
      expect(r.summary.usd_gap.gap_percent).toBe(30);
      expect(r.summary.alerts.join(" ")).toMatch(/Sin tasa propuesta EUR/);

      // La tasa activa no cambia
      const active = await db.query("select rate from public.commercial_rates where source_currency = 'USD' and status = 'active'");
      expect(active.rows[0].rate).toBe("95.00000000");

      // Regenerar: misma fila
      const id2 = await asUser(db, fin, async () =>
        (await db.query("select public.admin_generate_daily_report((now() at time zone 'Europe/Madrid')::date) id")).rows[0].id, S);
      expect(id2).toBe(id);

      // Enviado: ya no se regenera
      await asService(db, () => db.query("select public.system_mark_report_sent($1, array['a@b.test'])", [id]));
      await expectError(asUser(db, fin, () => db.query("select public.admin_generate_daily_report((now() at time zone 'Europe/Madrid')::date)"), S), /ya se envió/);
    }));

  it("referencia antigua: no propone tasa y lo avisa", () =>
    inRollback(pool, async (db) => {
      await isolate(db);
      const fin = await staff(db, "finance_admin");
      await record(db, fin, "bcv_usd", "100", "now() - interval '3 days'");
      const summary = await asUser(db, fin, async () => {
        const id = (await db.query("select public.admin_generate_daily_report((now() at time zone 'Europe/Madrid')::date) id")).rows[0].id;
        return (await db.query("select summary from public.daily_fx_reports where id = $1", [id])).rows[0].summary;
      }, S);
      expect(summary.proposals.USD.status).toBe("unavailable");
      expect(summary.proposals.USD.reason).toMatch(/desactualizada/);
      expect(summary.sources.find((s: { code: string }) => s.code === "bcv_usd").freshness).toBe("stale");
    }));

  it("permisos: solo reports.manage genera; destinatarios validados", () =>
    inRollback(pool, async (db) => {
      await isolate(db);
      const ops = await staff(db, "operations_admin");
      const fin = await staff(db, "finance_admin");
      await expectError(asUser(db, ops, () => db.query("select public.admin_generate_daily_report(current_date)"), S), /reports\.manage/);
      await expectError(asUser(db, fin, () => db.query("select public.admin_set_report_recipients(array['no-es-correo'])"), S), /no válido/);
      await asUser(db, fin, () => db.query("select public.admin_set_report_recipients(array['Dir@Aprada.test', 'dir@aprada.test', ''])"), S);
      const v = await db.query("select value from public.platform_settings where key = 'report_recipients'");
      expect(v.rows[0].value).toEqual(["dir@aprada.test"]);
    }));

  it("programador: no antes de las 08:00 locales, y una sola vez", () =>
    inRollback(pool, async (db) => {
      await isolate(db);
      const due = await asService(db, async () => (await db.query("select public.system_daily_report_due() d")).rows[0].d);
      const localHour = Number((await db.query("select extract(hour from now() at time zone 'Europe/Madrid') h")).rows[0].h);
      if (localHour < 8) expect(due).toBeNull();
      else {
        expect(due).not.toBeNull();
        const id = await asService(db, async () => (await db.query("select public.system_generate_daily_report($1) id", [due])).rows[0].id);
        await asService(db, () => db.query("select public.system_set_report_pdf($1, $2)", [id, `2026/12/informe-2026-12-11-${"a".repeat(8)}.pdf`]));
        expect(await asService(db, async () => (await db.query("select public.system_daily_report_due() d")).rows[0].d)).toBeNull();
      }
    }));
});

describe("Public Rate Sharing", () => {
  it("se construye con datos reales, exige aprobación y solo muestra lo autorizado", () =>
    inRollback(pool, async (db) => {
      await isolate(db);
      const fin = await staff(db, "finance_admin");
      const ops = await staff(db, "operations_admin");
      await activeRate(db, fin, "48", "EUR", "50");
      await record(db, fin, "bcv_usd", "100");

      await expectError(asUser(db, fin, () => db.query(
        "select public.admin_create_publication('Tasas de hoy', array['bcv_eur'], false, null, 24)"), S), /antiguos o inexistentes/);
      await expectError(asUser(db, ops, () => db.query(
        "select public.admin_create_publication('Tasas de hoy', array['bcv_usd'], true, null, 24)"), S), /publications\.manage/);

      const id = await asUser(db, fin, async () => (await db.query(
        "select public.admin_create_publication('Tasas de hoy', array['bcv_usd'], true, 'Orientativo', 24) id")).rows[0].id, S);
      const p = (await db.query("select * from public.public_rate_publications where id = $1", [id])).rows[0];
      expect(Object.keys(p.content).sort()).toEqual(["commercial_rates", "generated_at", "indicators", "note", "valid_until"]);
      expect(JSON.stringify(p.content)).not.toMatch(/margin|reference/);

      const view = (slug: string) => asService(db, async () =>
        (await db.query("select public.system_view_publication($1, 'h1', 'ua', null) v", [slug])).rows[0].v);
      expect(await view(p.slug)).toBeNull(); // borrador: invisible

      await expectError(asUser(db, fin, () => db.query("select public.admin_set_publication_status($1, 'activate')", [id]), S), /aprobadas/);
      await asUser(db, fin, () => db.query("select public.admin_set_publication_status($1, 'approve')", [id]), S);
      await asUser(db, fin, () => db.query("select public.admin_set_publication_status($1, 'activate')", [id]), S);
      const v = await view(p.slug);
      expect(v.title).toBe("Tasas de hoy");
      expect(v.content.commercial_rates[0]).toMatchObject({ currency: "EUR", rate: 48 });
      await view(p.slug); // misma huella en la misma hora: una visita
      expect((await db.query("select view_count from public.public_rate_publications where id = $1", [id])).rows[0].view_count).toBe(1);

      // Contenido aprobado: inmutable
      await expectError(db.query("update public.public_rate_publications set content = content || '{\"note\":\"x\"}' where id = $1", [id]), /no se modifica/);

      await expectError(asUser(db, fin, () => db.query("select public.admin_set_publication_status($1, 'disable', '')", [id]), S), /motivo/);
      await asUser(db, fin, () => db.query("select public.admin_set_publication_status($1, 'disable', 'Tasa actualizada')", [id]), S);
      expect(await view(p.slug)).toBeNull();
    }));

  it("doble control opcional y caducidad", () =>
    inRollback(pool, async (db) => {
      await isolate(db);
      const fin = await staff(db, "finance_admin");
      const sup = await staff(db, "super_admin");
      await activeRate(db, fin, "48", "EUR", "50");
      await db.query("update public.platform_settings set value = 'true' where key = 'publication_four_eyes'");
      const id = await asUser(db, fin, async () => (await db.query(
        "select public.admin_create_publication('Tasas APRADA', null, true, null, 1) id")).rows[0].id, S);
      await expectError(asUser(db, fin, () => db.query("select public.admin_set_publication_status($1, 'approve')", [id]), S), /otra persona/);
      await asUser(db, sup, () => db.query("select public.admin_set_publication_status($1, 'approve')", [id]), S);
      await asUser(db, sup, () => db.query("select public.admin_set_publication_status($1, 'activate')", [id]), S);
      await db.query("update public.public_rate_publications set expires_at = now() - interval '1 minute' where id = $1", [id]);
      const n = await asService(db, async () => (await db.query("select public.run_expire_publications() n")).rows[0].n);
      expect(n).toBe(1);
    }));

  it("un cliente no ve publicaciones, informes ni observaciones", () =>
    inRollback(pool, async (db) => {
      await isolate(db);
      const client = await createAuthUser(db);
      const fin = await staff(db, "finance_admin");
      await record(db, fin, "bcv_usd", "100");
      for (const t of ["public_rate_publications", "daily_fx_reports", "exchange_rate_observations"]) {
        const r = await asUser(db, client.id, async () => (await db.query(`select count(*)::int n from public.${t}`)).rows[0].n);
        expect(r).toBe(0);
      }
      await expectError(asUser(db, client.id, () => db.query("select * from public.admin_fx_overview()")), /fx\.read/);
    }));
});
