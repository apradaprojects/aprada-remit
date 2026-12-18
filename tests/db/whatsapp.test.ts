import type pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { asUser, createAuthUser, expectError, inRollback, newPool } from "./helpers";
import { ENC, HASH, KEY, activeRate, createBen, staff } from "./fixtures";

const pool = newPool();
afterAll(() => pool.end());

/** Como el servidor: service_role (sin sesión de usuario). */
async function asService<T>(db: pg.PoolClient, fn: () => Promise<T>): Promise<T> {
  await db.query("savepoint svc");
  try {
    await db.query("set local role service_role");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
    const r = await fn();
    await db.query("reset role");
    await db.query("release savepoint svc");
    return r;
  } catch (e) {
    await db.query("rollback to savepoint svc");
    await db.query("reset role");
    throw e;
  }
}

async function client(db: pg.PoolClient, approved = true) {
  const u = await createAuthUser(db, { first_name: "Ana" });
  if (approved) await db.query("update public.users set kyc_status = 'approved' where id = $1", [u.id]);
  return u.id;
}

async function link(db: pg.PoolClient, userId: string, phoneHash = HASH()) {
  const code = HASH();
  await asUser(db, userId, () => db.query("select public.set_my_whatsapp_link_code($1)", [code]));
  const r = await asService(db, () =>
    db.query("select public.system_whatsapp_link($1, $2, $3, '2233') r", [code, phoneHash, ENC()]),
  );
  return { phoneHash, result: r.rows[0].r as { ok: boolean; reason?: string; user_id?: string } };
}

describe("WhatsApp", () => {
  it("vincula con código de un solo uso y rechaza reutilizarlo", () =>
    inRollback(pool, async (db) => {
      const u = await client(db);
      const code = HASH();
      await asUser(db, u, () => db.query("select public.set_my_whatsapp_link_code($1)", [code]));
      const phone = HASH();
      const ok = await asService(db, () => db.query("select public.system_whatsapp_link($1, $2, $3, '2233') r", [code, phone, ENC()]));
      expect(ok.rows[0].r.ok).toBe(true);
      expect(ok.rows[0].r.first_name).toBe("Ana");
      const again = await asService(db, () => db.query("select public.system_whatsapp_link($1, $2, $3, '2233') r", [code, HASH(), ENC()]));
      expect(again.rows[0].r).toEqual({ ok: false, reason: "invalid_code" });
      // El cliente ve su vínculo pero no el número cifrado
      const mine = await asUser(db, u, () => db.query("select phone_last4 from public.whatsapp_links"));
      expect(mine.rows).toEqual([{ phone_last4: "2233" }]);
      await expectError(asUser(db, u, () => db.query("select phone_enc from public.whatsapp_links")), /permission denied/);
    }));

  it("código caducado, de otro usuario (simulador) o número ya usado por otra cuenta", () =>
    inRollback(pool, async (db) => {
      const a = await client(db);
      const b = await client(db);
      const code = HASH();
      await asUser(db, a, () => db.query("select public.set_my_whatsapp_link_code($1)", [code]));
      const other = await asService(db, () =>
        db.query("select public.system_whatsapp_link($1, $2, $3, 'SIM', true, $4) r", [code, HASH(), ENC(), b]),
      );
      expect(other.rows[0].r.reason).toBe("invalid_code");
      await db.query("update public.whatsapp_link_codes set expires_at = now() - interval '1 minute' where user_id = $1", [a]);
      const expired = await asService(db, () => db.query("select public.system_whatsapp_link($1, $2, $3, '1') r", [code, HASH(), ENC()]));
      expect(expired.rows[0].r.reason).toBe("invalid_code");
      const { phoneHash } = await link(db, a);
      const taken = await link(db, b, phoneHash);
      expect(taken.result.reason).toBe("phone_in_use");
    }));

  it("las funciones de sistema no son accesibles para clientes ni anónimos", () =>
    inRollback(pool, async (db) => {
      const u = await client(db);
      await expectError(asUser(db, u, () => db.query("select public.system_whatsapp_act($1, 'quote', '{}')", [HASH()])), /permission denied/);
      await expectError(asUser(db, null, () => db.query("select public.system_whatsapp_link($1, $2, $3, '1')", [HASH(), HASH(), ENC()])), /permission denied/);
      await expectError(asUser(db, u, () => db.query("select * from public.whatsapp_messages_x")), /does not exist/);
      await expectError(asUser(db, u, () => db.query("insert into public.whatsapp_links (user_id, phone_hash, phone_enc, phone_last4) values ($1, $2, $3, '1')", [u, HASH(), ENC()])), /permission denied/);
    }));

  it("cotiza y crea la orden con las mismas reglas que la web, como el cliente vinculado", () =>
    inRollback(pool, async (db) => {
      const sup = await staff(db, "super_admin");
      await activeRate(db, sup, "1000", "EUR");
      const u = await client(db);
      const ben = await createBen(db, u);
      const { phoneHash } = await link(db, u);
      const q = await asService(db, () =>
        db.query("select public.system_whatsapp_act($1, 'quote', $2) r", [phoneHash, { currency: "EUR", amount: "100", payout: "VES", idempotency_key: KEY() }]),
      );
      const quote = q.rows[0].r;
      expect(quote.send_amount).toBe(100);
      expect(quote).not.toHaveProperty("margin_percent");
      const o = await asService(db, () =>
        db.query("select public.system_whatsapp_act($1, 'order', $2) r", [phoneHash, { quote_id: quote.id, beneficiary_id: ben }]),
      );
      const orderId = o.rows[0].r as string;
      const { rows: [order] } = await db.query("select user_id, status, payment_method from public.remittance_orders where id = $1", [orderId]);
      expect(order).toEqual({ user_id: u, status: "pending_payment", payment_method: "bank_transfer" });
      // Auditoría: el actor es el cliente y consta el canal
      const { rows: audit } = await db.query("select actor_id from public.audit_logs where action = 'whatsapp_order' and entity_id = $1", [orderId]);
      expect(audit[0].actor_id).toBe(u);
      // El aviso de estado queda en la cola de WhatsApp
      const { rows: outbox } = await db.query("select count(*)::int n from public.whatsapp_outbox where user_id = $1", [u]);
      expect(outbox[0].n).toBeGreaterThan(0);
      // Tras la llamada, la identidad del cliente no queda fijada en la sesión
      const claims = await db.query("select current_setting('request.jwt.claims', true) c");
      expect(claims.rows[0].c ?? "").not.toContain(u);
    }));

  it("sin KYC aprobado la base de datos rechaza la orden", () =>
    inRollback(pool, async (db) => {
      const sup = await staff(db, "super_admin");
      await activeRate(db, sup, "1000", "EUR");
      const u = await client(db, false);
      const { phoneHash } = await link(db, u);
      await expectError(
        asService(db, async () => {
          const q = await db.query("select public.system_whatsapp_act($1, 'quote', $2) r", [phoneHash, { currency: "EUR", amount: "100", idempotency_key: KEY() }]);
          const ben = HASH(); // beneficiario inexistente: igualmente debe fallar antes por KYC
          return db.query("select public.system_whatsapp_act($1, 'order', $2)", [phoneHash, { quote_id: q.rows[0].r.id, beneficiary_id: "00000000-0000-4000-8000-" + ben.slice(0, 12) }]);
        }),
        /identidad|verific|KYC/i,
      );
    }));

  it("el servidor (service_role) escribe mensajes, sesiones y conversaciones con el equipo", () =>
    inRollback(pool, async (db) => {
      const h = HASH();
      await asService(db, async () => {
        await db.query("insert into public.whatsapp_messages (phone_hash, direction, transport, body) values ($1, 'in', 'cloud', 'hola')", [h]);
        await db.query("insert into public.whatsapp_sessions (phone_hash, state) values ($1, '{}')", [h]);
        await db.query("insert into public.whatsapp_handoffs (phone_hash, phone_enc, transport) values ($1, $2, 'cloud')", [h, ENC()]);
      });
      await expectError(asService(db, () => db.query("insert into public.whatsapp_messages (phone_hash, direction, transport, body) values ('x', 'in', 'cloud', 'hola')")), /check/);
    }));

  it("un número sin vincular no puede actuar", () =>
    inRollback(pool, async (db) => {
      await expectError(asService(db, () => db.query("select public.system_whatsapp_act($1, 'quote', '{}')", [HASH()])), /no vinculado/);
    }));

  it("desvincular borra el vínculo; respuesta del equipo exige permiso y MFA", () =>
    inRollback(pool, async (db) => {
      const u = await client(db);
      const { phoneHash } = await link(db, u);
      const { rows: [h] } = await db.query(
        "insert into public.whatsapp_handoffs (phone_hash, phone_last4, phone_enc, transport, user_id) values ($1, '2233', $2, 'simulator', $3) returning id",
        [phoneHash, ENC(), u],
      );
      const agent = await staff(db, "super_admin");
      await expectError(asUser(db, agent, () => db.query("select public.admin_whatsapp_reply($1, 'hola')", [h.id])), /MFA/);
      await expectError(asUser(db, u, () => db.query("select public.admin_whatsapp_reply($1, 'hola')", [h.id])), /autorizado/);
      const r = await asUser(db, agent, () => db.query("select public.admin_whatsapp_reply($1, 'Hola, te ayudo') r", [h.id]), { aal: "aal2" });
      expect(r.rows[0].r.transport).toBe("simulator");
      const msg = await db.query("select body, direction from public.whatsapp_messages where id = $1", [r.rows[0].r.message_id]);
      expect(msg.rows[0]).toEqual({ body: "👤 Hola, te ayudo", direction: "out" });
      await asUser(db, agent, () => db.query("select public.admin_whatsapp_close($1)", [h.id]), { aal: "aal2" });
      await expectError(asUser(db, agent, () => db.query("select public.admin_whatsapp_reply($1, 'otra')", [h.id]), { aal: "aal2" }), /cerrada/);
      const un = await asUser(db, u, () => db.query("select public.unlink_my_whatsapp() r"));
      expect(un.rows[0].r).toBe(true);
      const { rows } = await db.query("select 1 from public.whatsapp_links where user_id = $1", [u]);
      expect(rows).toHaveLength(0);
    }));
});
