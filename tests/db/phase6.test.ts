import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { asUser, createAuthUser, expectError, inRollback, newPool } from "./helpers";
import { KEY, activeRate, createBen, staff } from "./fixtures";

const pool = newPool();
afterAll(() => pool.end());
const S = { aal: "aal2" as const };
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows;

// =============================================================================
// Revisión automática de la superficie de la base de datos (catálogo)
// =============================================================================
describe("Revisión de RLS y privilegios (catálogo)", () => {
  it("todas las tablas públicas tienen RLS activado y forzado", async () => {
    const rows = await q(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and not (c.relrowsecurity and c.relforcerowsecurity)`);
    expect(rows).toEqual([]);
  });

  it("anon no tiene ningún privilegio sobre tablas ni ejecuta funciones", async () => {
    expect(await q("select table_name from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'")).toEqual([]);
    expect(await q(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'app') and has_function_privilege('anon', p.oid, 'EXECUTE')`)).toEqual([]);
  });

  it("authenticated solo lee: ninguna escritura directa salvo marcar notificaciones como leídas", async () => {
    expect(await q(`select table_name, privilege_type from information_schema.role_table_grants
      where grantee = 'authenticated' and table_schema = 'public' and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')`)).toEqual([]);
    const cols = await q(`select table_name, column_name from information_schema.column_privileges
      where grantee = 'authenticated' and table_schema = 'public' and privilege_type in ('INSERT', 'UPDATE')`);
    expect(cols).toEqual([{ table_name: "notifications", column_name: "read_at" }]);
  });

  it("las funciones SECURITY DEFINER fijan search_path", async () => {
    expect(await q(`select n.nspname || '.' || p.proname f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'app') and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`)).toEqual([]);
  });

  it("las funciones de sistema y de mantenimiento solo las ejecuta el servidor", async () => {
    const rows = await q(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname ~ '^(system_|run_)' and has_function_privilege('authenticated', p.oid, 'EXECUTE')`);
    expect(rows).toEqual([]);
  });

  it("en el esquema interno solo son invocables las funciones que usan RLS y vistas", async () => {
    const rows = await q(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'app' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'EXECUTE') order by 1`);
    expect(rows.map((r) => r.proname)).toEqual(["bank_account_balance", "is_staff", "staff_can"]);
  });

  it("las vistas respetan el RLS de quien consulta y los buckets son privados", async () => {
    const views = await q(`select c.relname, c.reloptions from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'v'`);
    for (const v of views) expect(v.reloptions).toContain("security_invoker=true");
    expect(await q("select id from storage.buckets where public")).toEqual([]);
  });

  it("las tablas de dinero e historial no se pueden borrar ni reescribir", async () => {
    const protectedTables = ["audit_logs", "ledger_transactions", "ledger_entries", "treasury_movements", "commissions",
      "exchange_rate_observations", "payment_proofs", "payout_proofs", "order_status_history", "incident_events",
      "bank_reconciliations", "daily_fx_reports", "public_rate_publications", "risk_alerts"];
    const rows = await q(`select c.relname, bool_or(t.tgtype & 8 = 8) has_delete_trigger
      from pg_class c join pg_namespace n on n.oid = c.relnamespace left join pg_trigger t on t.tgrelid = c.oid and not t.tgisinternal
      where n.nspname = 'public' and c.relname = any($1) group by c.relname`, [protectedTables]);
    const missing = protectedTables.filter((t) => !rows.find((r) => r.relname === t && r.has_delete_trigger));
    expect(missing).toEqual([]);
  });
});

// =============================================================================
// Límite de peticiones compartido
// =============================================================================
describe("Límite de peticiones en base de datos", () => {
  const hash = () => randomBytes(16).toString("hex");
  const hit = (db: pg.PoolClient | pg.Pool, key: string, limit = 5, win = 60) =>
    db.query("select * from public.system_rate_limit('login', $1, $2, $3)", [key, limit, win]).then((r) => r.rows[0]);

  it("permite hasta el límite y bloquea después, por clave", async () => {
    const k = hash();
    for (let i = 0; i < 5; i++) expect((await hit(pool, k)).allowed).toBe(true);
    const blocked = await hit(pool, k);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retry_after_seconds).toBeGreaterThan(0);
    expect((await hit(pool, hash())).allowed).toBe(true);
  });

  it("es atómico entre conexiones: 20 peticiones simultáneas con límite 10 → exactamente 10", async () => {
    const k = hash();
    const res = await Promise.all(Array.from({ length: 20 }, () => hit(pool, k, 10, 600)));
    expect(res.filter((r) => r.allowed).length).toBe(10);
  });

  it("rechaza claves en claro y no es invocable por usuarios", () =>
    inRollback(pool, async (db) => {
      await expectError(db.query("select * from public.system_rate_limit('login', '1.2.3.4', 5, 60)"), /no válidos/);
      const u = await createAuthUser(db);
      await expectError(asUser(db, u.id, () => db.query("select * from public.system_rate_limit('login', $1, 5, 60)", [hash()])), /permission denied/);
    }));
});

// =============================================================================
// Alertas de riesgo
// =============================================================================
async function client(db: pg.PoolClient, fin: string, opts: { oldAccount?: boolean } = {}) {
  const c = await createAuthUser(db);
  await db.query("update public.users set kyc_status = 'approved' where id = $1", [c.id]);
  if (opts.oldAccount) await db.query("update public.users set created_at = now() - interval '30 days' where id = $1", [c.id]);
  const benId = await createBen(db, c.id);
  const order = async (amount = "100", ben = benId) => {
    const qid = await asUser(db, c.id, async () => (await db.query("select id from public.create_quote('EUR', $1, $2)", [amount, KEY()])).rows[0].id);
    return asUser(db, c.id, async () => (await db.query("select public.create_order_from_quote($1, $2) id", [qid, ben])).rows[0].id as string);
  };
  void fin;
  return { id: c.id, benId, order };
}
/** Lleva una orden a «fondos confirmados» por el camino real (comprobante + revisión). */
async function fundsConfirmed(db: pg.PoolClient, clientId: string, ops: string, id: string) {
  const path = `${clientId}/orders/${id}/${randomUUID()}.pdf`;
  await db.query("insert into storage.objects (bucket_id, name) values ('payment-proofs', $1)", [path]);
  await asUser(db, clientId, () => db.query("select public.submit_payment_proof($1, $2, 'j.pdf', 'application/pdf', 10, $3)", [id, path, randomBytes(32).toString("hex")]));
  for (const to of ["payment_under_review", "funds_confirmed"]) {
    const v = (await db.query("select row_version from public.remittance_orders where id = $1", [id])).rows[0].row_version;
    await asUser(db, ops, () => db.query("select public.admin_transition_order($1, $2, null, $3)", [id, to, v]), S);
  }
  return (await db.query("select row_version from public.remittance_orders where id = $1", [id])).rows[0].row_version as number;
}

const alerts = async (db: pg.PoolClient, where: string, params: unknown[]) =>
  (await db.query(`select rule, severity, status, reference, id from public.risk_alerts where ${where} order by created_at`, params)).rows;

describe("Alertas de riesgo y fraude", () => {
  it("velocidad y fraccionamiento generan alertas; la alta bloquea el pago", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db, "finance_admin");
      const ops = await staff(db, "operations_admin");
      await activeRate(db, fin, "48", "EUR", "50");
      const c = await client(db, fin, { oldAccount: true });
      const o1 = await c.order("900");
      await c.order("900");
      const o3 = await c.order("900");
      const a = await alerts(db, "order_id = $1", [o3]);
      expect(a.map((x) => x.rule).sort()).toEqual(["structuring", "velocity"]);
      expect(a.find((x) => x.rule === "structuring")?.severity).toBe("high");
      expect(await alerts(db, "order_id = $1", [o1])).toEqual([]);

      // Pago bloqueado al intentar aprobarlo
      const ver = await fundsConfirmed(db, c.id, ops, o3);
      await expectError(asUser(db, ops, () => db.query("select public.admin_transition_order($1, 'pending_payout', null, $2)", [o3, ver]), S), /RISK_HOLD/);

      // Revisión: descartar con nota libera el pago
      const st = a.find((x) => x.rule === "structuring")!;
      await expectError(asUser(db, ops, () => db.query("select public.admin_review_risk_alert($1, 'dismissed', 'corto')", [st.id]), S), /entre 10 y 1000/);
      await asUser(db, ops, () => db.query("select public.admin_review_risk_alert($1, 'dismissed', 'Cliente habitual; ingresos verificados.')", [st.id]), S);
      await asUser(db, ops, () => db.query("select public.admin_transition_order($1, 'pending_payout', null, $2)", [o3, ver]), S);
      await expectError(asUser(db, ops, () => db.query("select public.admin_review_risk_alert($1, 'confirmed', 'Cambio de opinión posterior')", [st.id]), S), /ya fue revisada/);
    }));

  it("cuenta de destino compartida entre clientes: alerta alta; confirmar abre incidencia", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db, "finance_admin");
      const ops = await staff(db, "operations_admin");
      await activeRate(db, fin, "48", "EUR", "50");
      const shared = randomBytes(32).toString("hex");
      const a = await createAuthUser(db);
      const b = await createAuthUser(db);
      for (const u of [a, b]) await db.query("update public.users set kyc_status = 'approved', created_at = now() - interval '30 days' where id = $1", [u.id]);
      await createBen(db, a.id, shared);
      const benB = await createBen(db, b.id, shared);
      const qid = await asUser(db, b.id, async () => (await db.query("select id from public.create_quote('EUR', 100, $1)", [KEY()])).rows[0].id);
      const ord = await asUser(db, b.id, async () => (await db.query("select public.create_order_from_quote($1, $2) id", [qid, benB])).rows[0].id);
      const [al] = await alerts(db, "order_id = $1 and rule = 'shared_payout_account'", [ord]);
      expect(al.severity).toBe("high");
      const inc = await asUser(db, ops, async () =>
        (await db.query("select public.admin_review_risk_alert($1, 'confirmed', 'Cuenta usada por varios remitentes sin relación.', true) id", [al.id])).rows[0].id, S);
      expect(inc).toBeTruthy();
      const i = (await db.query("select category, severity from public.incidents where id = $1", [inc])).rows[0];
      expect(i).toEqual({ category: "fraud", severity: "high" });
      // Confirmada: el pago sigue bloqueado
      const ver = await fundsConfirmed(db, b.id, ops, ord);
      await expectError(asUser(db, ops, () => db.query("select public.admin_transition_order($1, 'pending_payout', null, $2)", [ord, ver]), S), /RISK_HOLD/);
    }));

  it("comprobante reutilizado genera alerta alta; cuenta nueva con importe alto, media", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db, "finance_admin");
      await activeRate(db, fin, "48", "EUR", "50");
      const c = await client(db, fin); // cuenta recién creada
      const o = await c.order("1600");
      expect((await alerts(db, "order_id = $1", [o])).map((x) => x.rule).sort()).toEqual(["new_account_high_amount", "new_beneficiary_high_amount"]);
      await db.query("insert into public.audit_logs (actor_kind, action, entity_table, entity_id) values ('system', 'proof.duplicate_hash', 'remittance_orders', $1)", [o]);
      expect((await alerts(db, "order_id = $1 and rule = 'duplicate_payment_proof'", [o]))[0].severity).toBe("high");
    }));

  it("las alertas no se borran ni se reescriben, y solo las ve el personal autorizado", () =>
    inRollback(pool, async (db) => {
      const fin = await staff(db, "finance_admin");
      await activeRate(db, fin, "48", "EUR", "50");
      const c = await client(db, fin);
      const o = await c.order("1200");
      const [al] = await alerts(db, "order_id = $1", [o]);
      await expectError(db.query("delete from public.risk_alerts where id = $1", [al.id]), /no se borran/);
      await expectError(db.query("update public.risk_alerts set severity = 'low' where id = $1", [al.id]), /no se modifica/);
      const aud = await staff(db, "auditor");
      expect(await asUser(db, aud, async () => (await db.query("select count(*)::int n from public.risk_alerts where id = $1", [al.id])).rows[0].n, S)).toBe(1);
      expect(await asUser(db, c.id, async () => (await db.query("select count(*)::int n from public.risk_alerts")).rows[0].n)).toBe(0);
      await expectError(asUser(db, aud, () => db.query("select public.admin_review_risk_alert($1, 'dismissed', 'Auditor no puede revisar')", [al.id]), S), /risk\.manage/);
      await expectError(asUser(db, fin, () => db.query("select public.admin_review_risk_alert($1, 'dismissed', 'Finanzas solo lee alertas')", [al.id]), S), /risk\.manage/);
    }));
});

// =============================================================================
// Concurrencia ampliada (conexiones independientes, sin transacción común)
// =============================================================================
describe("Concurrencia ampliada", () => {
  it("dos operadores cambian la misma orden a la vez: uno gana, el otro recibe STALE", async () => {
    const db = await pool.connect();
    const ids: Record<string, string> = {};
    try {
      await db.query("begin");
      // Preparación confirmada (datos de prueba persistentes, como en concurrency.test.ts)
      const fin = await staff(db, "finance_admin");
      const ops1 = await staff(db, "operations_admin");
      const ops2 = await staff(db, "operations_admin");
      await activeRate(db, fin, "48", "EUR", "50");
      const c = await createAuthUser(db);
      await db.query("update public.users set kyc_status = 'approved', created_at = now() - interval '30 days' where id = $1", [c.id]);
      const ben = await createBen(db, c.id);
      const qid = await asUser(db, c.id, async () => (await db.query("select id from public.create_quote('EUR', 100, $1)", [KEY()])).rows[0].id);
      ids.order = await asUser(db, c.id, async () => (await db.query("select public.create_order_from_quote($1, $2) id", [qid, ben])).rows[0].id);
      Object.assign(ids, { ops1, ops2 });
      await db.query("commit");
    } finally {
      db.release();
    }
    const ver = (await q("select row_version from public.remittance_orders where id = $1", [ids.order]))[0].row_version;
    const attempt = async (who: string, to: string) => {
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("set local role authenticated");
        await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: who, role: "authenticated", aal: "aal2" })]);
        await c.query("select public.admin_transition_order($1, $2, $3, $4)", [ids.order, to, "Prueba de concurrencia", ver]);
        await c.query("commit");
        return "ok";
      } catch (e) {
        await c.query("rollback");
        return (e as Error).message;
      } finally {
        c.release();
      }
    };
    const res = await Promise.all([attempt(ids.ops1, "payment_under_review"), attempt(ids.ops2, "cancelled")]);
    expect(res.filter((r) => r === "ok")).toHaveLength(1);
    expect(res.find((r) => r !== "ok")).toMatch(/STALE|modificada|otra persona|versión/i);
  });

  it("generar el informe del mismo día en paralelo deja una sola fila", async () => {
    const date = "2026-01-15"; // fecha pasada reservada a esta prueba
    const del = await pool.connect();
    try {
      await del.query("set session_replication_role = replica");
      await del.query("delete from public.daily_fx_reports where report_date = $1", [date]);
    } finally {
      await del.query("set session_replication_role = origin");
      del.release();
    }
    const run = async () => {
      const c = await pool.connect();
      try {
        await c.query("set role service_role");
        return (await c.query("select public.system_generate_daily_report($1) id", [date])).rows[0].id as string;
      } finally {
        await c.query("reset role");
        c.release();
      }
    };
    const ids = await Promise.all([run(), run(), run()]);
    expect(new Set(ids).size).toBe(1);
    expect((await q("select count(*)::int n from public.daily_fx_reports where report_date = $1", [date]))[0].n).toBe(1);
  });

  it("aprobar la misma publicación en paralelo: una sola aprobación", async () => {
    const db = await pool.connect();
    let pubId = "";
    let a = "";
    let b = "";
    try {
      await db.query("begin");
      const fin = await staff(db, "finance_admin");
      a = await staff(db, "super_admin");
      b = await staff(db, "super_admin");
      await activeRate(db, fin, "48", "EUR", "50");
      pubId = await asUser(db, fin, async () => (await db.query("select public.admin_create_publication('Concurrencia E2E', null, true, null, 1) id")).rows[0].id, S);
      await db.query("commit");
    } finally {
      db.release();
    }
    const approve = async (who: string) => {
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("set local role authenticated");
        await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: who, role: "authenticated", aal: "aal2" })]);
        await c.query("select public.admin_set_publication_status($1, 'approve')", [pubId]);
        await c.query("commit");
        return "ok";
      } catch (e) {
        await c.query("rollback");
        return (e as Error).message;
      } finally {
        c.release();
      }
    };
    const res = await Promise.all([approve(a), approve(b)]);
    expect(res.filter((r) => r === "ok")).toHaveLength(1);
    expect(res.find((r) => r !== "ok")).toMatch(/Solo se aprueban borradores/);
    // Limpieza lógica: se desactiva (las publicaciones no se borran)
    await pool.query("update public.public_rate_publications set status = 'disabled', disabled_at = now(), disabled_by = $2, disabled_reason = 'Prueba' where id = $1", [pubId, a]);
  });

  it("observaciones manuales simultáneas de la misma fuente: todas registradas y el histórico cuadra", async () => {
    // Fuente real de carga manual (no se crean fuentes de prueba visibles en el Back Office)
    const code = "dolarparalelo";
    const db = await pool.connect();
    let fin = "";
    try {
      await db.query("begin");
      fin = await staff(db, "finance_admin");
      await db.query("commit");
    } finally {
      db.release();
    }
    const src = (await q("select id from public.exchange_sources where code = $1", [code]))[0].id;
    const today = "(now() at time zone 'Europe/Madrid')::date";
    const before = (await q(`select coalesce(sum(observation_count), 0)::int n from public.exchange_rate_history where source_id = $1 and rate_date = ${today}`, [src]))[0].n;
    const last = Number((await q("select value from app.fx_latest($1)", [src]))[0]?.value ?? 100);
    const values = [0, 1, 2, 3, 4].map((i) => Math.round(last * (1 + i / 1000) * 100) / 100);
    const rec = async (v: number) => {
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("set local role authenticated");
        await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: fin, role: "authenticated", aal: "aal2" })]);
        await c.query("select public.admin_record_fx_observation($1, $2, now(), 'Prueba de concurrencia', true)", [code, v]);
        await c.query("commit");
      } finally {
        c.release();
      }
    };
    await Promise.all(values.map(rec)); // sin interbloqueos
    const after = (await q(`select observation_count n, close_value from public.exchange_rate_history where source_id = $1 and rate_date = ${today}`, [src]))[0];
    expect(after.n).toBe(before + 5);
    expect(values).toContain(Number(after.close_value));
  });
});
