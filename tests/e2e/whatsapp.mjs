/**
 * E2E del canal WhatsApp en modo simulador: vincular, enviar dinero, aviso de estado,
 * paso a una persona y respuesta desde el Back Office.
 *   node --env-file=.env.local tests/e2e/whatsapp.mjs [baseUrl] [carpetaCapturas]
 * SOLO contra la base de datos local: crea un cliente de prueba y una tasa EUR activa.
 */
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import pg from "pg";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? "/tmp/shots-whatsapp";
mkdirSync(SHOTS, { recursive: true });
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "owner-demo@apradaremit.test";
if (!process.env.NEXT_PUBLIC_SUPABASE_URL?.includes("127.0.0.1")) throw new Error("Solo contra la base de datos local");

function base32Decode(s) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of s.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
function totp(secret, t = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(t / 1000 / 30)));
  const h = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "✔" : "✘"} ${name}${detail ? ` — ${detail}` : ""}`);
};

// ---------- Datos de prueba ----------
const sys = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres" });
await db.connect();
const pw = `${randomBytes(9).toString("base64url")}Aa9`;
const email = `wa-${randomBytes(4).toString("hex")}@example.test`;
const { data: created, error: cErr } = await sys.auth.admin.createUser({
  email, password: pw, email_confirm: true,
  user_metadata: { first_name: "Ana", last_name: "López", country_of_residence: "ES", terms_accepted: true },
});
if (cErr) throw cErr;
const uid = created.user.id;
await db.query("update public.users set kyc_status = 'approved' where id = $1", [uid]);
const { rows: [ben] } = await db.query(
  `insert into public.beneficiaries (user_id, first_name, last_name, document_type, document_last4) values ($1, 'María', 'Pérez', 'V', '5678') returning id`, [uid]);
await db.query(
  `insert into public.beneficiary_accounts (beneficiary_id, version, payout_method, bank_code, account_type, account_number_enc, account_number_hash,
     account_last4, holder_document_type, holder_document_enc, created_by)
   values ($1, 1, 'bank_transfer', '0134', 'corriente', 'v1.x.y.z', $2, '4321', 'V', 'v1.a.b.c', $3)`,
  [ben.id, randomBytes(32).toString("hex"), uid]);
const { rows: [rate] } = await db.query("select id from public.commercial_rates where source_currency = 'EUR' and payout_currency = 'VES' and status = 'active'");
if (!rate) {
  const { rows: [admin] } = await db.query("select id from public.users where lower(email) = lower($1)", [ADMIN_EMAIL]);
  await db.query("update public.fees set is_active = false where source_currency = 'EUR' and is_active");
  const { rows: [fee] } = await db.query(
    `insert into public.fees (name, source_currency, fixed_amount, percent, min_fee, min_send_amount, max_send_amount, is_active, created_by)
     values ('Estándar', 'EUR', 1.5, 1, 2.5, 10, 3000, true, $1) returning id`, [admin.id]);
  await db.query(
    `insert into public.commercial_rates (source_currency, rate, margin_percent, fee_id, status, activated_at, activated_by, created_by)
     values ('EUR', 1098, 3, $1, 'active', now(), $2, $2)`, [fee.id, admin.id]);
}
// Contraseña y MFA del administrador local
const { rows: [adm] } = await db.query("select id from public.users where lower(email) = lower($1)", [ADMIN_EMAIL]);
const adminPw = `${randomBytes(9).toString("base64url")}Aa9`;
await sys.auth.admin.updateUserById(adm.id, { password: adminPw, email_confirm: true });
const { data: factors } = await sys.auth.admin.mfa.listFactors({ userId: adm.id });
for (const f of factors?.factors ?? []) await sys.auth.admin.mfa.deleteFactor({ userId: adm.id, id: f.id });

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const errors = [];
const shot = async (page, name, full = false) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full });
try {
  const cctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "es-ES", deviceScaleFactor: 2 });
  const c = await cctx.newPage();
  c.on("pageerror", (e) => errors.push(e.message));
  await c.goto(BASE + "/login");
  await c.fill("#email", email);
  await c.fill("#password", pw);
  await c.locator('button[type="submit"]').click();
  await c.waitForURL("**/cuenta**");
  await c.goto(BASE + "/cuenta/whatsapp");
  check("Pestaña WhatsApp en la cuenta", (await c.locator('a[href="/cuenta/whatsapp"]').count()) > 0);
  await c.getByTestId("wa-unlinked").waitFor();
  const outCount = () => c.getByTestId("wa-out").count();
  const say = async (text) => {
    const before = await outCount();
    await c.getByTestId("wa-input").fill(text);
    await c.getByTestId("wa-input").press("Enter");
    await c.waitForFunction((n) => document.querySelectorAll('[data-testid="wa-out"]').length > n, before, { timeout: 15000 });
    await c.waitForTimeout(300);
    return c.getByTestId("wa-out").last().innerText();
  };
  const tap = async (name) => {
    const before = await outCount();
    await c.getByTestId("wa-chat").getByRole("button", { name, exact: true }).last().click();
    await c.waitForFunction((n) => document.querySelectorAll('[data-testid="wa-out"]').length > n, before, { timeout: 15000 });
    await c.waitForTimeout(300);
    return c.getByTestId("wa-out").last().innerText();
  };

  let r = await say("Hola");
  check("Sin vincular: explica cómo vincular", r.includes("VINCULAR"));
  await c.getByTestId("wa-generate-code").click();
  const code = (await c.getByTestId("wa-link-code").innerText()).trim();
  check("Código generado", /^VINCULAR [A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code), code);
  await shot(c, "50-whatsapp-codigo");
  r = await say(code);
  check("Número vinculado", r.includes("vinculado"));
  await c.getByTestId("wa-linked").waitFor({ timeout: 10000 });

  r = await say("menu");
  check("Menú con lista", r.includes("Enviar dinero"));
  await c.getByTestId("wa-chat").getByRole("button", { name: "Ver opciones" }).last().click();
  await c.getByTestId("wa-list-sheet").waitFor();
  await shot(c, "51-whatsapp-menu");
  const before = await outCount();
  await c.getByTestId("wa-list-sheet").getByRole("button", { name: /Ver la tasa de hoy/ }).click();
  await c.waitForFunction((n) => document.querySelectorAll('[data-testid="wa-out"]').length > n, before);
  r = await c.getByTestId("wa-out").last().innerText();
  check("Tasa del día", r.includes("1 EUR"));

  r = await say("enviar 100 €");
  check("Atajo «enviar 100 €» pide beneficiario", r.includes("María Pérez") && r.includes("100,00"));
  r = await say("1");
  check("Cotización con importe recibido", r.includes("Cotización") && /recibe: .*VES/.test(r), r.split("\n").find((l) => l.includes("recibe")));
  await shot(c, "52-whatsapp-cotizacion");
  await tap("Pagar transferencia");
  const all = await c.getByTestId("wa-chat").innerText();
  check("Operación creada con instrucciones de pago", /Operación YU-\d{6}-[A-Z0-9]{6} creada/.test(all) && all.includes("Concepto"));
  await c.waitForTimeout(400);
  await shot(c, "53-whatsapp-pago");
  const { rows: orders } = await db.query("select reference, status from public.remittance_orders where user_id = $1", [uid]);
  check("La orden existe en la BD y está pendiente de pago", orders.length === 1 && orders[0].status === "pending_payment", orders[0]?.reference);

  // Aviso de estado: el equipo confirma el pago (como lo haría desde el Back Office)
  await db.query("update public.remittance_orders set status = 'payment_under_review' where user_id = $1", [uid]).catch(() => null);
  await c.waitForTimeout(9500); // el simulador recoge avisos cada 8 s
  const notif = await c.locator('[data-testid="wa-out"].border-l-4').count();
  check("Aviso de estado recibido en el chat", notif >= 1, `${notif} avisos`);

  r = await say("estado");
  check("Mis operaciones", r.includes(orders[0]?.reference ?? "YU-"));

  r = await say("agente");
  check("Paso a una persona", r.includes("persona del equipo"));
  await c.getByTestId("wa-input").fill("Hola, ¿puedo pagar mañana?");
  await c.getByTestId("wa-input").press("Enter");
  await c.waitForTimeout(1500);
  const silent = await outCount();

  // ---------- Back Office ----------
  const actx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "es-ES", deviceScaleFactor: 2 });
  const a = await actx.newPage();
  a.on("pageerror", (e) => errors.push(e.message));
  await a.goto(BASE + "/login");
  await a.fill("#email", ADMIN_EMAIL);
  await a.fill("#password", adminPw);
  await a.getByRole("button", { name: "Acceder" }).click();
  await a.waitForURL("**/admin/mfa");
  await a.getByText("Clave manual").waitFor();
  const secret = (await a.locator("code").innerText()).trim();
  await a.fill("#code", totp(secret));
  await a.getByRole("button", { name: "Verificar" }).click();
  await a.waitForURL(BASE + "/admin");
  await a.goto(BASE + "/admin/whatsapp");
  check("Back Office: modo simulador", (await a.getByTestId("wa-mode").innerText()).includes("simulador"));
  const h = a.getByTestId("handoff").filter({ hasText: "Ana López" });
  await h.waitFor();
  check("Back Office: conversación esperando", (await h.innerText()).includes("¿puedo pagar mañana?"));
  await h.locator("textarea").fill("Hola Ana, sí: tienes 2 horas desde que creaste la operación. Si necesitas más tiempo, cancélala y crea otra mañana.");
  await h.getByRole("button", { name: "Responder" }).click();
  await a.waitForTimeout(1500);
  await a.reload();
  await a.getByTestId("handoff").first().waitFor();
  await shot(a, "55-admin-whatsapp", true);
  check("Sidebar con WhatsApp", (await a.locator('a[href="/admin/whatsapp"]').count()) > 0);

  await c.waitForTimeout(9500);
  const reply = await c.getByTestId("wa-out").last().innerText();
  check("El asistente calló durante la conversación con el equipo", silent >= 1);
  check("El cliente recibe la respuesta del equipo", reply.includes("tienes 2 horas"));
  await shot(c, "54-whatsapp-agente");
  r = await say("menu");
  check("MENU devuelve al asistente", r.includes("asistente automático"));

  // Móvil
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "es-ES", isMobile: true, deviceScaleFactor: 3, storageState: await cctx.storageState() });
  const m = await mctx.newPage();
  await m.goto(BASE + "/cuenta/whatsapp");
  await m.getByTestId("wa-simulator").scrollIntoViewIfNeeded();
  await m.waitForTimeout(800);
  await m.getByTestId("wa-simulator").screenshot({ path: `${SHOTS}/56-whatsapp-movil.png` });
} finally {
  await browser.close();
  await db.end();
}
check("Sin errores de JavaScript", errors.length === 0, errors.slice(0, 3).join(" | "));
const failed = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - failed}/${results.length} comprobaciones correctas. Capturas en ${SHOTS}`);
process.exit(failed ? 1 : 0);
