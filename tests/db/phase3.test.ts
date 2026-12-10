import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { asUser, createAuthUser, expectError, inRollback, newPool } from "./helpers";
import { KEY, activeRate, createBen, staff } from "./fixtures";

const pool = newPool();
afterAll(() => pool.end());

const SHA = () => randomBytes(32).toString("hex");

/** Cliente verificado con beneficiario, tasa EUR activa y cotización vigente. */
async function scenario(db: pg.PoolClient, opts: { kyc?: string; amount?: string } = {}) {
  const fin = await staff(db, "finance_admin");
  const ops = await staff(db, "operations_admin");
  const client = await createAuthUser(db);
  await db.query("update public.users set kyc_status = $2 where id = $1", [client.id, opts.kyc ?? "approved"]);
  await activeRate(db, fin, "50");
  const benId = await createBen(db, client.id);
  const quote = async (amount = opts.amount ?? "100") =>
    asUser(db, client.id, async () => (await db.query("select id from public.create_quote('EUR', $1, $2)", [amount, KEY()])).rows[0].id as string);
  const quoteId = await quote();
  return { fin, ops, client: client.id, benId, quoteId, quote };
}

const createOrder = (db: pg.PoolClient, userId: string, quoteId: string, benId: string) =>
  asUser(db, userId, async () => (await db.query("select public.create_order_from_quote($1, $2) id", [quoteId, benId])).rows[0].id as string);

async function uploadProof(db: pg.PoolClient, userId: string, orderId: string, sha = SHA()) {
  const path = `${userId}/orders/${orderId}/${randomUUID()}.pdf`;
  await db.query("insert into storage.objects (bucket_id, name) values ('payment-proofs', $1)", [path]);
  const r = await asUser(db, userId, () =>
    db.query("select public.submit_payment_proof($1, $2, 'justificante.pdf', 'application/pdf', 1234, $3) id", [orderId, path, sha]),
  );
  return { path, sha, id: r.rows[0].id as string | null };
}

const version = async (db: pg.PoolClient, id: string) =>
  (await db.query("select row_version, status from public.remittance_orders where id = $1", [id])).rows[0] as { row_version: number; status: string };

const transition = (db: pg.PoolClient, staffId: string, orderId: string, to: string, v: number, reason: string | null = null) =>
  asUser(db, staffId, () => db.query("select public.admin_transition_order($1, $2, $3, $4)", [orderId, to, reason, v]), { aal: "aal2" });

describe("Aceptar cotización → orden", () => {
  it("crea la orden con condiciones congeladas, instrucciones de pago y plazo del servidor", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const orderId = await createOrder(db, s.client, s.quoteId, s.benId);
      const o = (await db.query("select * from public.remittance_orders where id = $1", [orderId])).rows[0];
      const q = (await db.query("select * from public.quotes where id = $1", [s.quoteId])).rows[0];
      expect(o.status).toBe("pending_payment");
      expect([o.send_amount, o.fee_amount, o.rate_applied, o.receive_amount_ves]).toEqual([q.send_amount, q.fee_amount, q.rate_applied, q.receive_amount_ves]);
      expect(q.status).toBe("accepted");
      expect(o.payment_instructions).toMatchObject({ concept: o.reference, currency: "EUR", amount: 100 });
      expect(o.payment_instructions.details.iban).toBeTruthy();
      expect(o.beneficiary_snapshot).toMatchObject({ first_name: "María", account_last4: "1234", bank_code: "0134" });
      expect(JSON.stringify(o.beneficiary_snapshot)).not.toMatch(/v1\./); // sin datos cifrados en la instantánea
      const mins = (new Date(o.payment_due_at).getTime() - new Date(o.created_at).getTime()) / 60000;
      expect(Math.round(mins)).toBe(120);
      const hist = await db.query("select from_status, to_status from public.order_status_history where order_id = $1 order by id", [orderId]);
      expect(hist.rows).toEqual([
        { from_status: null, to_status: "quote_accepted" },
        { from_status: "quote_accepted", to_status: "pending_payment" },
      ]);
      const n = await db.query("select type from public.notifications where order_id = $1", [orderId]);
      expect(n.rows.map((r) => r.type)).toEqual(["order.pending_payment"]);
    }));

  it("es idempotente: reintentar devuelve la misma orden; otro beneficiario se rechaza", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const a = await createOrder(db, s.client, s.quoteId, s.benId);
      const b = await createOrder(db, s.client, s.quoteId, s.benId);
      expect(b).toBe(a);
      const other = await createBen(db, s.client);
      await expectError(createOrder(db, s.client, s.quoteId, other), "ya se usó");
      expect((await db.query("select count(*)::int c from public.remittance_orders where quote_id = $1", [s.quoteId])).rows[0].c).toBe(1);
    }));

  it("exige KYC aprobado, cotización propia y vigente, y beneficiario propio", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db, { kyc: "pending" });
      await expectError(createOrder(db, s.client, s.quoteId, s.benId), "KYC_REQUIRED");
      await db.query("update public.users set kyc_status = 'approved' where id = $1", [s.client]);

      const intruder = await createAuthUser(db);
      await db.query("update public.users set kyc_status = 'approved' where id = $1", [intruder.id]);
      const intruderBen = await createBen(db, intruder.id);
      await expectError(createOrder(db, intruder.id, s.quoteId, intruderBen), "inexistente");
      await expectError(createOrder(db, s.client, s.quoteId, intruderBen), "Beneficiario no válido");

      await db.query("alter table public.quotes disable trigger quotes_guard");
      await db.query("update public.quotes set created_at = now() - interval '20 minutes', expires_at = now() - interval '1 second' where id = $1", [s.quoteId]);
      await db.query("alter table public.quotes enable trigger quotes_guard");
      await expectError(createOrder(db, s.client, s.quoteId, s.benId), "QUOTE_EXPIRED");
    }));

  it("aplica el límite de órdenes abiertas y el límite diario", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db, { amount: "1000" });
      await createOrder(db, s.client, s.quoteId, s.benId);
      await createOrder(db, s.client, await s.quote("1000"), s.benId);
      await createOrder(db, s.client, await s.quote("900"), s.benId);
      await expectError(createOrder(db, s.client, await s.quote("50"), s.benId), "demasiadas operaciones");
      // Libera una (cancelándola) y prueba el límite diario de 3000
      const open = (await db.query("select id from public.remittance_orders where user_id = $1 and send_amount = 900", [s.client])).rows[0].id;
      await asUser(db, s.client, () => db.query("select public.cancel_my_order($1, 'me equivoqué')", [open]));
      await expectError(createOrder(db, s.client, await s.quote("1001"), s.benId), "LIMIT");
      await createOrder(db, s.client, await s.quote("1000"), s.benId);
    }));
});

describe("Comprobantes del cliente", () => {
  it("sube comprobante, pasa a 'comprobante adjuntado' y bloquea reutilizarlo en otra operación", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const o1 = await createOrder(db, s.client, s.quoteId, s.benId);
      const { sha } = await uploadProof(db, s.client, o1);
      expect((await version(db, o1)).status).toBe("proof_uploaded");
      await expectError(uploadProof(db, s.client, o1, sha), "mismo comprobante");
      const o2 = await createOrder(db, s.client, await s.quote(), s.benId);
      // Reutilizado en otra operación: no se registra (NULL), la orden no avanza y queda auditado
      expect((await uploadProof(db, s.client, o2, sha)).id).toBeNull();
      expect((await version(db, o2)).status).toBe("pending_payment");
      const audit = await db.query("select count(*)::int n from public.audit_logs where action = 'proof.duplicate_hash' and entity_id = $1", [o2]);
      expect(audit.rows[0].n).toBe(1);
      // Ruta de fichero de otra orden o de otro usuario
      const bad = `${s.client}/orders/${o1}/${randomUUID()}.pdf`;
      await db.query("insert into storage.objects (bucket_id, name) values ('payment-proofs', $1)", [bad]);
      await expectError(
        asUser(db, s.client, () => db.query("select public.submit_payment_proof($1, $2, 'x.pdf', 'application/pdf', 1, $3)", [o2, bad, SHA()])),
        "Fichero no válido",
      );
      // Con comprobante ya no puede cancelar el cliente
      await expectError(asUser(db, s.client, () => db.query("select public.cancel_my_order($1, null)", [o1])), "antes de subir");
    }));

  it("las órdenes impagadas caducan por proceso de sistema y ya no admiten comprobante", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const o = await createOrder(db, s.client, s.quoteId, s.benId);
      await db.query("alter table public.remittance_orders disable trigger remittance_orders_guard");
      await db.query("update public.remittance_orders set payment_due_at = now() - interval '1 minute' where id = $1", [o]);
      await db.query("alter table public.remittance_orders enable trigger remittance_orders_guard");
      await expectError(uploadProof(db, s.client, o), "plazo de pago ha vencido");
      expect((await db.query("select app.expire_unpaid_orders() n")).rows[0].n).toBeGreaterThanOrEqual(1);
      expect((await version(db, o)).status).toBe("payment_expired");
      const h = await db.query("select reason from public.order_status_history where order_id = $1 and to_status = 'payment_expired'", [o]);
      expect(h.rows[0].reason).toMatch(/automático/);
    }));
});

describe("Gestión manual por el personal", () => {
  it("flujo completo con permisos por transición, justificante de pago y concurrencia optimista", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const o = await createOrder(db, s.client, s.quoteId, s.benId);
      await uploadProof(db, s.client, o);

      // Sin MFA o sin permiso: no
      await expectError(asUser(db, s.ops, () => db.query("select public.admin_transition_order($1, 'payment_under_review', null, 3)", [o])), "No autorizado");
      await expectError(asUser(db, s.client, () => db.query("select public.admin_transition_order($1, 'funds_confirmed', null, 3)", [o])), "No autorizado");

      let v = (await version(db, o)).row_version;
      await transition(db, s.ops, o, "payment_under_review", v);
      // Versión obsoleta: otro operador ya la movió
      await expectError(transition(db, s.ops, o, "funds_confirmed", v), "STALE");
      v = (await version(db, o)).row_version;
      // Transición imposible
      await expectError(transition(db, s.ops, o, "completed", v), "no permitida");
      await transition(db, s.ops, o, "funds_confirmed", v);
      expect((await db.query("select status from public.payment_proofs where order_id = $1", [o])).rows[0].status).toBe("accepted");

      // Finanzas no tiene orders.approve_payout; operaciones sí
      v = (await version(db, o)).row_version;
      await expectError(transition(db, s.fin, o, "pending_payout", v), "No autorizado");
      await transition(db, s.ops, o, "pending_payout", v);

      // payout_sent solo con justificante
      v = (await version(db, o)).row_version;
      await expectError(transition(db, s.ops, o, "payout_sent", v), "justificante");
      const details = await asUser(db, s.ops, async () => (await db.query("select public.admin_payout_details($1) d", [o])).rows[0].d, { aal: "aal2" });
      expect(details.account_number_enc).toMatch(/^v1\./);
      expect((await db.query("select count(*)::int c from public.audit_logs where action = 'order.payout_details_viewed' and entity_id = $1", [o])).rows[0].c).toBe(1);

      const path = `${s.client}/orders/${o}/payout-${randomUUID()}.png`;
      await db.query("insert into storage.objects (bucket_id, name) values ('payout-proofs', $1)", [path]);
      const payout = (ref: string, p = path) =>
        asUser(db, s.ops, () => db.query("select public.admin_register_payout($1, $2, $3, 'pago.png', 'image/png', 999, $4, $5, now())", [o, v, p, SHA(), ref]), { aal: "aal2" });
      await expectError(payout("x"), "referencia bancaria");
      await expectError(payout("REF-0001", `${s.client}/orders/${o}/otro.png`), "Justificante no válido");
      await payout("REF-0001");
      v = (await version(db, o)).row_version;
      await transition(db, s.ops, o, "beneficiary_paid", v);
      v = (await version(db, o)).row_version;
      await transition(db, s.ops, o, "completed", v);

      const final = (await db.query("select * from public.remittance_orders where id = $1", [o])).rows[0];
      expect(final.status).toBe("completed");
      expect(final.funds_confirmed_by).toBe(s.ops);
      expect(final.completed_by).toBe(s.ops);
      const hist = await db.query("select to_status from public.order_status_history where order_id = $1 order by id", [o]);
      expect(hist.rows.map((r) => r.to_status)).toEqual([
        "quote_accepted", "pending_payment", "proof_uploaded", "payment_under_review", "funds_confirmed",
        "pending_payout", "payout_sent", "beneficiary_paid", "completed",
      ]);
      const notifs = await db.query("select count(*)::int c from public.notifications where order_id = $1", [o]);
      expect(notifs.rows[0].c).toBe(8);
      // El historial y los justificantes son inmutables
      await expectError(db.query("delete from public.order_status_history where order_id = $1", [o]), "");
      await expectError(db.query("update public.payout_proofs set bank_reference = 'otra' where order_id = $1", [o]), "");
    }));

  it("cancelar o poner en revisión exige motivo; cuatro ojos opcional para aprobar el pago", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const o = await createOrder(db, s.client, s.quoteId, s.benId);
      let v = (await version(db, o)).row_version;
      await expectError(transition(db, s.ops, o, "cancelled", v, "no"), "motivo");
      await uploadProof(db, s.client, o);
      v = (await version(db, o)).row_version;
      await transition(db, s.ops, o, "payment_under_review", v);
      v = (await version(db, o)).row_version;
      await transition(db, s.ops, o, "funds_confirmed", v);
      await db.query("update public.platform_settings set value = 'true' where key = 'require_four_eyes_payout'");
      v = (await version(db, o)).row_version;
      await expectError(transition(db, s.ops, o, "pending_payout", v), "cuatro ojos");
      const ops2 = await staff(db, "operations_admin");
      await transition(db, ops2, o, "pending_payout", v);
      v = (await version(db, o)).row_version;
      await transition(db, ops2, o, "under_review", v, "Verificar titularidad de la cuenta");
      const h = await db.query("select reason from public.order_status_history where order_id = $1 and to_status = 'under_review'", [o]);
      expect(h.rows[0].reason).toBe("Verificar titularidad de la cuenta");
    }));

  it("el cliente solo ve sus órdenes y no puede modificarlas directamente", () =>
    inRollback(pool, async (db) => {
      const s = await scenario(db);
      const o = await createOrder(db, s.client, s.quoteId, s.benId);
      const other = await createAuthUser(db);
      const seen = await asUser(db, other.id, async () => (await db.query("select count(*)::int c from public.remittance_orders where id = $1", [o])).rows[0].c);
      expect(seen).toBe(0);
      await expectError(asUser(db, s.client, () => db.query("update public.remittance_orders set status = 'completed' where id = $1", [o])), "permission denied");
      await expectError(asUser(db, other.id, () => db.query("select public.cancel_my_order($1, null)", [o])), "inexistente");
    }));
});
