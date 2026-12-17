/**
 * E2E del envío exprés (sin cuenta completa) en navegador real contra la app en local.
 *   node --env-file=.env.local tests/e2e/express.mjs [baseUrl] [carpetaCapturas]
 * Recorre: portada → /envio-expres (aviso de privacidad) → código por email (Mailpit) → documento →
 * documento + selfie → el personal aprueba (la selfie se borra, validez 12 meses) → beneficiario →
 * envío por transferencia → enlace de seguimiento sin sesión → límite trimestral → registro completo.
 */
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import pg from "pg";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? "/tmp/shots-express";
mkdirSync(SHOTS, { recursive: true });
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "owner-demo@apradaremit.test";
const DB_URL = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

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
  results.push({ name, ok, detail });
  console.log(`${ok ? "✔" : "✘"} ${name}${detail ? ` — ${detail}` : ""}`);
};
async function mailCode(to, after) {
  for (let i = 0; i < 20; i++) {
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
    for (const m of list.messages ?? []) {
      if (new Date(m.Created).getTime() < after) continue;
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json();
      const code = full.Text?.match(/\b(\d{6})\b/)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

const sys = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const db = new pg.Client({ connectionString: DB_URL });
await db.connect();

const adminPassword = `${randomBytes(9).toString("base64url")}Aa9`;
const { data: adminRow } = await sys.from("users").select("id").ilike("email", ADMIN_EMAIL).single();
await sys.auth.admin.updateUserById(adminRow.id, { password: adminPassword });
const { data: factors } = await sys.auth.admin.mfa.listFactors({ userId: adminRow.id });
for (const f of factors?.factors ?? []) await sys.auth.admin.mfa.deleteFactor({ userId: adminRow.id, id: f.id });

const rnd = () => ({ r: randomBytes(1)[0], g: randomBytes(1)[0], b: randomBytes(1)[0] });
const png = await sharp({ create: { width: 300, height: 190, channels: 3, background: rnd() } }).png().toBuffer();
const jpg = await sharp({ create: { width: 300, height: 191, channels: 3, background: rnd() } }).jpeg().toBuffer();
const email = `expres-${Date.now()}@example.test`;
const phone = `+34 6${String(randomBytes(4).readUInt32BE() % 100000000).padStart(8, "0")}`;

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const consoleErrors = [];
try {
  // =================== Entrada sin cuenta ===================
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(`[cliente] ${m.text()}`));
  await page.goto(BASE + "/");
  await page.getByTestId("home-express").click();
  await page.waitForURL("**/envio-expres");
  const notice = await page.getByTestId("express-privacy").innerText();
  check("Aviso de privacidad aprobado visible antes de empezar", /10 años/.test(notice) && /selfie/i.test(notice), notice.replace(/\s+/g, " ").slice(0, 90));
  await page.getByRole("button", { name: "Recibir código por email" }).click();
  await page.locator("#acceptTerms-error, [id$=acceptTerms-error], p[role=alert]").first().waitFor();
  check("Sin aceptar términos y privacidad no se envía el código", page.url().endsWith("/envio-expres"));
  await page.fill("#firstName", "Lucía");
  await page.fill("#lastName", "Rangel");
  await page.fill("#email", email);
  await page.fill("#phone", phone);
  await page.locator("label", { hasText: "Acepto las" }).getByRole("checkbox").click();
  await page.locator("label", { hasText: "He leído el aviso" }).getByRole("checkbox").click();
  await page.screenshot({ path: `${SHOTS}/51-envio-expres.png`, fullPage: true });
  const sentAt = Date.now() - 2000;
  await page.getByRole("button", { name: "Recibir código por email" }).click();
  await page.waitForURL("**/envio-expres/codigo");
  const code = await mailCode(email, sentAt);
  check("Código de 6 cifras recibido por email (Mailpit)", Boolean(code));
  await page.fill("#code", code === "000000" ? "111111" : "000000");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByText("Código incorrecto o caducado.").waitFor();
  check("Código incorrecto rechazado", page.url().includes("/envio-expres/codigo"));
  await page.fill("#code", code);
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForURL("**/cuenta/expres", { timeout: 15000 });
  const { rows: [u] } = await db.query("select id, is_express, account_type from public.users where email = $1", [email]);
  check("Cuenta exprés creada sin contraseña", u?.is_express === true && u.account_type === "client");
  const { rows: [dev] } = await db.query("select count(*)::int n from public.client_devices where user_id = $1", [u.id]);
  check("Dispositivo registrado (solo HMAC de una cookie aleatoria)", dev.n === 1);

  // =================== Identidad ===================
  await page.selectOption("#documentType", "passport");
  await page.selectOption("#documentCountry", "VE");
  await page.fill("#documentNumber", `P${Date.now().toString().slice(-8)}`);
  await page.fill("#dateOfBirth", "1990-02-14");
  await page.getByRole("button", { name: "Guardar identidad" }).click();
  // Al guardarse, la página pasa al paso 2 (el formulario desaparece)
  await page.locator("#file-selfie").waitFor();
  const { rows: [prof] } = await db.query("select document_last4, address_line1 from public.user_profiles where user_id = $1", [u.id]);
  check("Documento guardado sin pedir dirección", Boolean(prof.document_last4) && prof.address_line1 === null);
  await page.setInputFiles("#file-document_front", { name: "pasaporte.png", mimeType: "image/png", buffer: png });
  await page.setInputFiles("#file-selfie", { name: "selfie.jpg", mimeType: "image/jpeg", buffer: jpg });
  await page.getByText("Subido").nth(1).waitFor();
  await page.getByRole("button", { name: "Enviar para revisión" }).click();
  let k = { kyc_status: "not_started" };
  for (let i = 0; i < 30 && k.kyc_status === "not_started"; i++) {
    await new Promise((r) => setTimeout(r, 500));
    k = (await db.query("select kyc_status from public.users where id = $1", [u.id])).rows[0];
  }
  check("Verificación enviada", k.kyc_status === "pending" || k.kyc_status === "in_review", k.kyc_status);
  await page.screenshot({ path: `${SHOTS}/52-expres-verificacion.png`, fullPage: true });

  // =================== El personal aprueba ===================
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "es-ES" });
  const admin = await adminCtx.newPage();
  admin.on("console", (m) => m.type() === "error" && consoleErrors.push(`[admin] ${m.text()}`));
  await admin.goto(BASE + "/login");
  await admin.fill("#email", ADMIN_EMAIL);
  await admin.fill("#password", adminPassword);
  await admin.getByRole("button", { name: "Acceder" }).click();
  await admin.waitForURL("**/admin/mfa");
  await admin.getByText("Clave manual").waitFor();
  const secret = (await admin.locator("code").innerText()).trim();
  await admin.fill("#code", totp(secret));
  await admin.getByRole("button", { name: "Verificar" }).click();
  await admin.waitForURL(BASE + "/admin");
  await admin.goto(BASE + `/admin/clientes/${u.id}`);
  check("Back Office marca al cliente como envío exprés", await admin.getByText("Envío exprés").first().isVisible());
  await admin.getByRole("button", { name: "Aprobar" }).click();
  await admin.getByText("KYC: approved").waitFor();
  const { rows: [kv] } = await db.query("select kyc_status, kyc_valid_until from public.users where id = $1", [u.id]);
  const months = (new Date(kv.kyc_valid_until) - Date.now()) / (30.4 * 86400000);
  check("KYC aprobado con validez de 12 meses", kv.kyc_status === "approved" && months > 11.5 && months < 12.5, String(kv.kyc_valid_until));
  const { data: objs } = await sys.storage.from("kyc-documents").list(`${u.id}/kyc`);
  const { rows: files } = await db.query("select f->>'kind' kind, f ? 'deleted_at' deleted from public.identity_verifications v, jsonb_array_elements(v.metadata->'files') f where v.user_id = $1", [u.id]);
  const selfie = files.find((f) => f.kind === "selfie");
  check("Selfie borrada tras la verificación (queda el documento)", (objs ?? []).length === 1 && selfie?.deleted === true, `${(objs ?? []).length} fichero(s) en Storage; ${JSON.stringify(files)}`);
  await admin.screenshot({ path: `${SHOTS}/53-admin-expres.png`, fullPage: true });

  // =================== Beneficiario y envío ===================
  await page.goto(BASE + "/cuenta/beneficiarios/nuevo");
  await page.fill("#firstName", "Pedro");
  await page.fill("#lastName", "Rangel");
  await page.fill("#documentNumber", "14555666");
  await page.selectOption("#bankCode", "0134");
  await page.fill("#accountNumber", "0134 0000 11 2222333344");
  await page.getByText("He revisado los datos").click();
  await page.getByRole("button", { name: "Guardar beneficiario" }).click();
  await page.waitForURL(/\/cuenta\/beneficiarios\/[0-9a-f-]{36}$/);

  async function sendTransfer(amount) {
    await page.goto(BASE + "/cuenta/enviar");
    await page.fill("#amount", String(amount));
    await page.getByText("Transferencia o Pago Móvil en Venezuela").click();
    await page.getByRole("button", { name: "Obtener cotización garantizada" }).click();
    await page.waitForURL(/\/cuenta\/cotizaciones\/[0-9a-f-]{36}/);
    await page.locator("#accept").click();
    await page.getByRole("button", { name: "Confirmar envío" }).click();
  }
  await sendTransfer(600);
  await page.waitForURL(/\/cuenta\/operaciones\/[0-9a-f-]{36}/);
  const orderId = page.url().split("/").pop().split("?")[0];
  const trackUrl = (await page.getByTestId("tracking-url").innerText()).trim();
  check("Enlace de seguimiento en la operación", /\/seguimiento\/(?:AR|YU)-\d{6}-[0-9A-F]{6}\/[A-Za-z0-9_-]{32}$/.test(trackUrl), trackUrl);
  await page.screenshot({ path: `${SHOTS}/54-expres-operacion.png`, fullPage: true });

  const anon = await browser.newContext({ locale: "es-ES" });
  const tp = await anon.newPage();
  tp.on("console", (m) => m.type() === "error" && !/404/.test(m.text()) && consoleErrors.push(`[seguimiento] ${m.text()}`));
  const path = new URL(trackUrl).pathname;
  await tp.goto(BASE + path);
  const tracked = await tp.getByTestId("tracking").innerText();
  check("Seguimiento sin sesión: estado e importe, sin datos personales",
    /Pendiente de pago|pago/i.test(await tp.getByTestId("tracking-status").innerText()) && /P\. R\./.test(tracked) && !/Pedro|Rangel|3344|0134/.test(tracked),
    tracked.replace(/\s+/g, " ").slice(0, 120));
  const robots = await tp.locator('meta[name="robots"]').getAttribute("content");
  check("Seguimiento no indexable", /noindex/.test(robots ?? ""), robots ?? "");
  await tp.screenshot({ path: `${SHOTS}/55-seguimiento.png`, fullPage: true });
  const bad = await anon.request.get(BASE + path.replace(/.$/, (c) => (c === "A" ? "B" : "A")));
  check("Token alterado → 404", bad.status() === 404, String(bad.status()));
  await anon.close();

  // =================== Límite trimestral ===================
  await sendTransfer(450);
  await page.getByText(/hasta 1\.?000.*trimestre/).waitFor();
  check("Límite de 1.000 € por trimestre aplicado (quedan 400 €)", /te quedan 400/.test(await page.locator("main").innerText()));
  check("El error enlaza a límites / cuenta completa", (await page.locator('a[href="/cuenta/expres"]').count()) >= 1);
  await page.screenshot({ path: `${SHOTS}/56-expres-limite.png`, fullPage: true });
  await page.goto(BASE + "/cuenta/expres");
  const usage = await page.getByTestId("express-usage").innerText();
  check("Uso del trimestre visible (1 de 3 envíos, 600 €)", /1\s*(de|\/)\s*3/.test(usage) && /600/.test(usage), usage.replace(/\s+/g, " "));

  // =================== Pasar a cuenta completa ===================
  await page.fill("#password", "corta");
  await page.fill("#confirm", "corta");
  await page.getByRole("button", { name: "Completar registro" }).click();
  await page.locator("#password[aria-invalid=true]").waitFor();
  check("Registro completo exige contraseña segura", true);
  await page.fill("#addressLine1", "Calle Mayor 10");
  await page.fill("#city", "Madrid");
  await page.fill("#postalCode", "28013");
  await page.fill("#password", "ClaveSegura2026");
  await page.fill("#confirm", "ClaveSegura2026");
  await page.getByRole("button", { name: "Completar registro" }).click();
  let upgraded = false;
  for (let i = 0; i < 20 && !upgraded; i++) {
    upgraded = (await db.query("select is_express from public.users where id = $1", [u.id])).rows[0].is_express === false;
    if (!upgraded) await new Promise((r) => setTimeout(r, 500));
  }
  check("Cuenta completa: deja de ser exprés", upgraded);
  const login = await browser.newContext({ locale: "es-ES" });
  const lpg = await login.newPage();
  await lpg.goto(BASE + "/login");
  await lpg.fill("#email", email);
  await lpg.fill("#password", "ClaveSegura2026");
  await lpg.getByRole("button", { name: "Acceder" }).click();
  await lpg.waitForURL(BASE + "/cuenta", { timeout: 15000 });
  check("Entra con email y contraseña y ve el panel normal", !(await lpg.getByTestId("express-home").count()));
  await login.close();
  const { rows: [aud] } = await db.query("select count(*)::int n from public.audit_logs where action = 'client.express_upgraded' and entity_id = $1", [u.id]);
  check("El cambio queda auditado", aud.n === 1);

  const lp = await browser.newPage({ locale: "es-ES" });
  await lp.goto(BASE + "/login");
  check("Login enlaza a la entrada con código", (await lp.getByTestId("login-express").locator('a[href="/envio-expres?entrar=1"]').count()) === 1);
  await lp.close();
  void orderId;

  check("Sin errores de consola", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (e) {
  check("Error inesperado", false, e.message.split("\n")[0]);
  console.error(e);
} finally {
  await browser.close();
  await db.end();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} comprobaciones superadas`);
process.exit(failed ? 1 : 0);
