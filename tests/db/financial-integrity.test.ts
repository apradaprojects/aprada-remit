import { afterAll, describe, expect, it } from "vitest";
import {
  createAuthUser, expectError, inRollback, makeStaff, newPool, seedBeneficiary, seedOrder, seedQuote, seedRate,
} from "./helpers";
import { ORDER_STATUSES, canTransition } from "@/modules/orders/status";

const pool = newPool();
afterAll(() => pool.end());

describe("cotizaciones", () => {
  it("una cotización solo puede generar una orden", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      const client = await createAuthUser(db);
      const rate = await seedRate(db, admin.id);
      const q = await seedQuote(db, client.id, rate);
      const ben = await seedBeneficiary(db, client.id);
      await seedOrder(db, client.id, q, ben);
      await expectError(seedOrder(db, client.id, q, ben), "remittance_orders_quote_id_key");
    }));

  it("una cotización vencida no puede aceptarse", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      const client = await createAuthUser(db);
      const rate = await seedRate(db, admin.id);
      const expired = await seedQuote(db, client.id, rate, { expiresInSeconds: -60 });
      await expectError(
        db.query("update public.quotes set status = 'accepted', accepted_at = now() where id = $1", [expired]),
        "ha vencido",
      );
      const valid = await seedQuote(db, client.id, rate);
      await db.query("update public.quotes set status = 'accepted', accepted_at = now() where id = $1", [valid]);
    }));

  it("las condiciones de una cotización están congeladas", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      const client = await createAuthUser(db);
      const q = await seedQuote(db, client.id, await seedRate(db, admin.id));
      await expectError(db.query("update public.quotes set rate_applied = 2000 where id = $1", [q]), "inmutables");
      await expectError(db.query("delete from public.quotes where id = $1", [q]), "inmutable");
    }));

  it("los importes deben cuadrar (neto = enviado − comisión; recibe = neto × tasa)", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      const client = await createAuthUser(db);
      const rate = await seedRate(db, admin.id);
      await expectError(
        db.query(
          `insert into public.quotes (user_id, commercial_rate_id, fee_id, source_currency, send_amount, fee_amount, net_amount,
             rate_applied, margin_percent, receive_amount_ves, expires_at)
           values ($1, $2, $3, 'EUR', 100, 5, 95, 1000, 3, 99999, now() + interval '10 minutes')`,
          [client.id, rate.rateId, rate.feeId],
        ),
        "check constraint",
      );
    }));
});

describe("tasas comerciales", () => {
  it("solo una tasa activa por moneda y no se modifica una vez publicada", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      const r = await seedRate(db, admin.id);
      await expectError(
        db.query(
          `insert into public.commercial_rates (source_currency, rate, fee_id, status, activated_at, activated_by)
           values ('EUR', 1100, $1, 'active', now(), $2)`,
          [r.feeId, admin.id],
        ),
        "commercial_rates_one_active_per_currency",
      );
      await expectError(db.query("update public.commercial_rates set rate = 1 where id = $1", [r.rateId]), "no puede modificarse");
      await db.query("update public.commercial_rates set status = 'inactive', deactivated_at = now() where id = $1", [r.rateId]);
    }));
});

describe("órdenes", () => {
  it("la matriz de transiciones de la BD coincide exactamente con la del código", async () => {
    const { rows } = await pool.query(
      `select a::text f, b::text t, app.order_transition_allowed(a, b) ok
       from unnest(enum_range(null::public.order_status)) a, unnest(enum_range(null::public.order_status)) b`,
    );
    expect(rows).toHaveLength(ORDER_STATUSES.length ** 2);
    for (const r of rows) expect(r.ok, `${r.f} → ${r.t}`).toBe(canTransition(r.f, r.t));
  });

  it("rechaza transiciones no permitidas y registra el historial de las válidas", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      const client = await createAuthUser(db);
      const o = await seedOrder(db, client.id, await seedQuote(db, client.id, await seedRate(db, admin.id)), await seedBeneficiary(db, client.id));
      await expectError(db.query("update public.remittance_orders set status = 'funds_confirmed', funds_confirmed_by = $2 where id = $1", [o.id, admin.id]), "no permitida");
      await db.query("update public.remittance_orders set status = 'proof_uploaded' where id = $1", [o.id]);
      await db.query("update public.remittance_orders set status = 'payment_under_review' where id = $1", [o.id]);
      const { rows } = await db.query("select from_status, to_status from public.order_status_history where order_id = $1 order by id", [o.id]);
      expect(rows.map((r) => `${r.from_status ?? "∅"}→${r.to_status}`)).toEqual([
        "∅→pending_payment",
        "pending_payment→proof_uploaded",
        "proof_uploaded→payment_under_review",
      ]);
      const { rows: v } = await db.query("select row_version from public.remittance_orders where id = $1", [o.id]);
      expect(v[0].row_version).toBe(3);
    }));

  it("no se puede completar una orden sin sus requisitos", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      const client = await createAuthUser(db);
      const o = await seedOrder(db, client.id, await seedQuote(db, client.id, await seedRate(db, admin.id)), await seedBeneficiary(db, client.id));
      await db.query("set local session_replication_role = replica"); // salta la matriz para aislar el CHECK
      await expectError(db.query("update public.remittance_orders set status = 'completed' where id = $1", [o.id]), "check constraint");
    }));

  it("las condiciones económicas y el destino de una orden no cambian", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      const client = await createAuthUser(db);
      const ben = await seedBeneficiary(db, client.id);
      const o = await seedOrder(db, client.id, await seedQuote(db, client.id, await seedRate(db, admin.id)), ben);
      await expectError(db.query("update public.remittance_orders set beneficiary_snapshot = '{}' where id = $1", [o.id]), "congeladas");
      await expectError(db.query("delete from public.remittance_orders where id = $1", [o.id]), "inmutable");
    }));
});

describe("beneficiarios", () => {
  it("los datos bancarios no se editan: se versionan", () =>
    inRollback(pool, async (db) => {
      const client = await createAuthUser(db);
      const ben = await seedBeneficiary(db, client.id);
      await expectError(db.query("update public.beneficiary_accounts set account_last4 = '9999' where id = $1", [ben.accountId]), "nueva versión");
      await db.query("update public.beneficiary_accounts set is_current = false, superseded_at = now() where id = $1", [ben.accountId]);
      await db.query(
        `insert into public.beneficiary_accounts (beneficiary_id, version, payout_method, bank_code, account_type, pago_movil_phone,
            holder_document_type, holder_document_enc) values ($1, 2, 'pago_movil', '0102', 'pago_movil', '+584141234567', 'V', 'enc')`,
        [ben.beneficiaryId],
      );
      await expectError(db.query("update public.beneficiary_accounts set is_current = true where id = $1", [ben.accountId]), "no puede reactivarse");
    }));
});

describe("tesorería y liquidez", () => {
  async function vesAccount(db: import("pg").PoolClient, opening: number) {
    const { rows } = await db.query(
      `insert into public.bank_accounts (name, bank_name, country, currency, purpose, opening_balance)
       values ('Banesco VES', 'Banesco', 'VE', 'VES', 'payout', $1) returning id`,
      [opening],
    );
    return rows[0].id as string;
  }

  it("reserva liquidez y bloquea reservas por encima del disponible", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      const client = await createAuthUser(db);
      const rate = await seedRate(db, admin.id);
      const ben = await seedBeneficiary(db, client.id);
      const o1 = await seedOrder(db, client.id, await seedQuote(db, client.id, rate), ben);
      const o2 = await seedOrder(db, client.id, await seedQuote(db, client.id, rate), ben);
      const acc = await vesAccount(db, 150000);
      await db.query("insert into public.liquidity_reservations (bank_account_id, order_id, amount) values ($1, $2, 95000)", [acc, o1.id]);
      await expectError(
        db.query("insert into public.liquidity_reservations (bank_account_id, order_id, amount) values ($1, $2, 95000)", [acc, o2.id]),
        "Liquidez insuficiente",
      );
      const { rows } = await db.query("select current_balance, reserved, available from app.bank_account_balance($1)", [acc]);
      expect(rows[0]).toEqual({ current_balance: "150000.00", reserved: "95000.00", available: "55000.00" });
      // Duplicar la reserva activa de la misma orden está prohibido
      await expectError(
        db.query("insert into public.liquidity_reservations (bank_account_id, order_id, amount) values ($1, $2, 1)", [acc, o1.id]),
        "liquidity_reservations_one_active_per_order",
      );
    }));

  it("la salida que consume su reserva no se cuenta dos veces y la reserva no puede reutilizarse", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      const client = await createAuthUser(db);
      const o = await seedOrder(db, client.id, await seedQuote(db, client.id, await seedRate(db, admin.id)), await seedBeneficiary(db, client.id));
      const acc = await vesAccount(db, 95000);
      const r = await db.query("insert into public.liquidity_reservations (bank_account_id, order_id, amount) values ($1, $2, 95000) returning id", [acc, o.id]);
      const m = await db.query(
        `insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, order_id, reservation_id, description)
         values ($1, 'out', 'payout_out', 95000, 'VES', $2, $3, 'Pago beneficiario') returning id`,
        [acc, o.id, r.rows[0].id],
      );
      await db.query("update public.liquidity_reservations set status = 'consumed', consumed_at = now(), consumed_movement_id = $2 where id = $1", [r.rows[0].id, m.rows[0].id]);
      await expectError(db.query("update public.liquidity_reservations set status = 'released', released_at = now(), release_reason = 'x' where id = $1", [r.rows[0].id]), "ya está consumed");
      const { rows } = await db.query("select available from app.bank_account_balance($1)", [acc]);
      expect(rows[0].available).toBe("0.00");
    }));

  it("no permite saldo negativo sin autorización especial y los movimientos son inmutables", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      const fin = await createAuthUser(db);
      await makeStaff(db, admin.id, "super_admin");
      await makeStaff(db, fin.id, "finance_admin");
      const acc = await vesAccount(db, 1000);
      const out = (override: string | null) =>
        db.query(
          `insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, description, negative_override_by, negative_override_note)
           values ($1, 'out', 'bank_fee', 5000, 'VES', 'Comisión', $2, $3) returning id`,
          [acc, override, override ? "Autorizado" : null],
        );
      await expectError(out(null), "Saldo insuficiente");
      await expectError(out(fin.id), "Saldo insuficiente"); // finance_admin no tiene treasury.override_negative
      const m = await out(admin.id);
      await expectError(db.query("update public.treasury_movements set amount = 1 where id = $1", [m.rows[0].id]), "inmutable");
      await expectError(db.query("delete from public.treasury_movements where id = $1", [m.rows[0].id]), "inmutable");
      await expectError(
        db.query(`insert into public.treasury_movements (bank_account_id, direction, kind, amount, currency, description) values ($1, 'in', 'adjustment', 1, 'EUR', 'x')`, [acc]),
        "no coincide",
      );
    }));
});

describe("libro mayor", () => {
  it("rechaza asientos descuadrados al confirmar y prohíbe modificar los existentes", async () => {
    const db = await pool.connect();
    try {
      await db.query("begin");
      const tx = await db.query("insert into public.ledger_transactions (description) values ('Test descuadrado') returning id");
      await db.query("insert into public.ledger_entries (transaction_id, account_code, side, amount, currency) values ($1, '1000.EUR', 'debit', 100, 'EUR')", [tx.rows[0].id]);
      await db.query("insert into public.ledger_entries (transaction_id, account_code, side, amount, currency) values ($1, '2000.EUR', 'credit', 90, 'EUR')", [tx.rows[0].id]);
      await expectError(db.query("commit"), "descuadrado");
    } finally {
      await db.query("rollback").catch(() => {});
      db.release();
    }
  });

  it("acepta asientos cuadrados, valida la moneda de la cuenta y es inmutable", () =>
    inRollback(pool, async (db) => {
      const tx = await db.query("insert into public.ledger_transactions (description) values ('Cobro') returning id");
      await db.query(
        `insert into public.ledger_entries (transaction_id, account_code, side, amount, currency) values
         ($1, '1000.EUR', 'debit', 100, 'EUR'), ($1, '2000.EUR', 'credit', 95, 'EUR'), ($1, '4000.EUR', 'credit', 5, 'EUR')`,
        [tx.rows[0].id],
      );
      await db.query("set constraints all immediate"); // fuerza la comprobación diferida ahora
      await expectError(db.query("update public.ledger_entries set amount = 1 where transaction_id = $1", [tx.rows[0].id]), "inmutable");
      await expectError(
        db.query("insert into public.ledger_entries (transaction_id, account_code, side, amount, currency) values ($1, '1000.EUR', 'debit', 1, 'USD')", [tx.rows[0].id]),
        "no opera en USD",
      );
    }));
});

describe("auditoría", () => {
  it("registra quién cambió qué y no puede alterarse", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      const client = await createAuthUser(db);
      const o = await seedOrder(db, client.id, await seedQuote(db, client.id, await seedRate(db, admin.id)), await seedBeneficiary(db, client.id));
      await db.query("select set_config('app.actor_id', $1, true)", [admin.id]);
      await db.query("update public.remittance_orders set status = 'cancelled', cancel_reason = 'Prueba', cancelled_at = now(), cancelled_by = $2 where id = $1", [o.id, admin.id]);
      const { rows } = await db.query(
        "select id, actor_id, changed_fields from public.audit_logs where entity_table = 'remittance_orders' and entity_id = $1 and action = 'UPDATE'",
        [o.id],
      );
      expect(rows[0].actor_id).toBe(admin.id);
      expect(rows[0].changed_fields).toEqual(expect.arrayContaining(["status", "cancel_reason", "cancelled_by"]));
      await expectError(db.query("delete from public.audit_logs where id = $1", [rows[0].id]), "inmutable");
      await expectError(db.query("update public.audit_logs set action = 'x' where id = $1", [rows[0].id]), "inmutable");
    }));

  it("oculta los campos cifrados en el registro", () =>
    inRollback(pool, async (db) => {
      const client = await createAuthUser(db);
      const ben = await seedBeneficiary(db, client.id);
      const { rows } = await db.query("select new_data from public.audit_logs where entity_table = 'beneficiary_accounts' and entity_id = $1", [ben.accountId]);
      expect(rows[0].new_data.account_number_enc).toBe("[cifrado]");
      expect(rows[0].new_data.account_number_hash).toBe("[cifrado]");
    }));
});

describe("publicaciones públicas", () => {
  it("rechaza contenido no autorizado (márgenes, datos internos)", () =>
    inRollback(pool, async (db) => {
      const admin = await createAuthUser(db);
      await expectError(
        db.query(`insert into public.public_rate_publications (title, content, created_by) values ('x', '{"generated_at":"now","margin":3}', $1)`, [admin.id]),
        /check constraint|no autorizado/,
      );
      await expectError(
        db.query(`insert into public.public_rate_publications (title, content, created_by) values ('x', '{"generated_at":"now","clientes":[]}', $1)`, [admin.id]),
        "no autorizado",
      );
      await db.query(
        `insert into public.public_rate_publications (title, content, created_by) values ('Tasas hoy', '{"generated_at":"now","commercial_rates":[{"currency":"EUR","rate":"1000"}]}', $1)`,
        [admin.id],
      );
    }));
});
