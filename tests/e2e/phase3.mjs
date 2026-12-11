/**
 * E2E de la Fase 3 (operaciones) en navegador real contra la app en local.
 *   node --env-file=.env.local tests/e2e/phase3.mjs [baseUrl] [carpetaCapturas]
 * Recorre el ciclo completo: cotización → confirmar envío → instrucciones de pago DEMO →
 * comprobante (tipo real, duplicados) → Back Office con MFA (colas, comprobar, confirmar
 * fondos, aprobar, ver datos de pago auditado, registrar pago con justificante, entregar,
 * completar) → seguimiento y notificaciones del cliente → controles de acceso a ficheros.
 */
import { createCipheriv, createHmac, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import pg from "pg";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? "/tmp/shots3";
mkdirSync(SHOTS, { recursive: true });
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "owner-demo@apradaremit.test";
const DB_URL = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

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
// Mismo formato que src/lib/crypto.ts (los datos del beneficiario se crean cifrados)
const norm = (v) => v.replace(/[\s.\-]/g, "").toUpperCase();
function enc(v) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", Buffer.from(process.env.FIELD_ENCRYPTION_KEY, "base64"), iv);
  const ct = Buffer.concat([c.update(norm(v), "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), ct.toString("base64")].join(".");
}
const hmac = (v) => createHmac("sha256", process.env.FIELD_HASH_KEY).update(norm(v)).digest("hex");

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✔" : "✘"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const sys = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const db = new pg.Client({ connectionString: DB_URL });
await db.connect();

async function asUser(userId, fn, aal = "aal1") {
  await db.query("begin");
  try {
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated", aal })]);
    const r = await fn();
    await db.query("commit");
    return r;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}

// ---------- Preparación ----------
const adminPassword = `${randomBytes(9).toString("base64url")}Aa9`;
const { data: adminRow } = await sys.from("users").select("id").ilike("email", ADMIN_EMAIL).single();
await sys.auth.admin.updateUserById(adminRow.id, { password: adminPassword });
const { data: factors } = await sys.auth.admin.mfa.listFactors({ userId: adminRow.id });
for (const f of factors?.factors ?? []) await sys.auth.admin.mfa.deleteFactor({ userId: adminRow.id, id: f.id });

// Tasa EUR activa (autorizada por el superadmin, como exige el flujo)
const { rows: act } = await db.query("select rate from public.commercial_rates where source_currency='EUR' and payout_currency='VES' and status='active'");
if (act.length === 0) {
  await asUser(adminRow.id, async () => {
    const fee = await db.query("select public.admin_create_fee('E2E F3 EUR', 'EUR', 1.5, 1, 2.5, 40, 20, 3000) id");
    const r = await db.query("select public.admin_create_rate('EUR', 58.2, 60, 'bcv_eur', 3, $1, 'E2E fase 3') id", [fee.rows[0].id]);
    await db.query("select public.admin_activate_rate($1, true)", [r.rows[0].id]);
  }, "aal2");
}

// Imágenes únicas por ejecución (la huella SHA-256 de un comprobante no puede repetirse entre órdenes)
const rnd = () => ({ r: randomBytes(1)[0], g: randomBytes(1)[0], b: randomBytes(1)[0] });
const png = await sharp({ create: { width: 320, height: 200, channels: 3, background: rnd() } }).png().toBuffer();
const png2 = await sharp({ create: { width: 320, height: 201, channels: 3, background: rnd() } }).png().toBuffer();
const jpg = await sharp({ create: { width: 320, height: 202, channels: 3, background: rnd() } }).jpeg().toBuffer();

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const consoleErrors = [];
// Las pruebas negativas (fichero falso, duplicado) provocan 415/422 a propósito
const expected4xx = (t) => /Failed to load resource: .* (415|422)/.test(t);
try {
  // =================== Cliente: alta con KYC aprobado y beneficiario ===================
  const clientCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
  const page = await clientCtx.newPage();
  page.on("console", (m) => m.type() === "error" && !expected4xx(m.text()) && consoleErrors.push(`[cliente] ${m.text()}`));
  const clientEmail = `cliente-f3-${Date.now()}@example.test`;
  const clientPassword = "ClaveSegura2026";
  await page.goto(BASE + "/registro");
  await page.fill("#firstName", "Lucía");
  await page.fill("#lastName", "Rojas");
  await page.fill("#email", clientEmail);
  await page.fill("#phone", "+34 622 333 444");
  await page.fill("#password", clientPassword);
  await page.getByText("Acepto los términos y condiciones").click();
  await page.getByText("Acepto la política de privacidad").click();
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.waitForURL("**/cuenta", { timeout: 15000 });
  const { data: clientRow } = await sys.from("users").select("id").eq("email", clientEmail).single();
  const clientId = clientRow.id;

  const benId = await asUser(clientId, async () => {
    const r = await db.query(
      `select public.create_beneficiary('José', 'Rojas', 'Papá', 'V', $1, $2, $3,
         'bank_transfer', '0102', 'corriente', $4, $5, $6, null) id`,
      [enc("V12345678"), hmac("V12345678"), "5678", enc("01020123450000001234"), hmac(`acc-${clientId}`), "1234"],
    );
    return r.rows[0].id;
  });

  // Sin KYC aprobado no se puede confirmar
  await page.goto(BASE + `/cuenta/enviar?beneficiario=${benId}`);
  await page.fill("#amount", "200");
  await page.getByText("Recibe en Venezuela").waitFor();
  await page.getByRole("button", { name: "Obtener cotización garantizada" }).click();
  await page.waitForURL(/\/cuenta\/cotizaciones\/[0-9a-f-]{36}/);
  check("Sin KYC: la cotización pide verificar identidad y no ofrece confirmar",
    (await page.getByText("Verifica tu identidad para enviar").isVisible()) &&
    (await page.getByRole("button", { name: "Confirmar envío" }).count()) === 0);

  // KYC aprobado (el flujo de revisión se probó en la Fase 2)
  await db.query("update public.users set kyc_status = 'approved' where id = $1", [clientId]);

  // =================== Confirmar envío ===================
  await page.reload();
  await page.getByTestId("confirm-order-form").waitFor();
  await page.getByRole("button", { name: "Confirmar envío" }).click();
  await page.getByText("Debes aceptar las condiciones.").waitFor();
  check("Confirmar exige aceptar condiciones", true);
  await page.screenshot({ path: `${SHOTS}/21-cotizacion-confirmar.png`, fullPage: true });
  const quoteId = page.url().split("/").pop().split("?")[0];
  await page.locator("#accept").click();
  await page.getByRole("button", { name: "Confirmar envío" }).click();
  await page.waitForURL(/\/cuenta\/operaciones\/[0-9a-f-]{36}/);
  const orderId = page.url().split("/").pop();
  const { rows: [ord] } = await db.query(
    `select o.*, q.status q_status, q.rate_applied q_rate, q.receive_amount q_recv
       from public.remittance_orders o join public.quotes q on q.id = o.quote_id where o.id = $1`, [orderId]);
  check("Orden creada en pending_payment desde la cotización", ord.status === "pending_payment" && ord.quote_id === quoteId && ord.q_status === "accepted");
  check("Importes congelados = cotización", Number(ord.rate_applied) === Number(ord.q_rate) && Number(ord.receive_amount) === Number(ord.q_recv), `${ord.rate_applied} / ${ord.receive_amount}`);
  check("Snapshot del beneficiario sin datos completos", !JSON.stringify(ord.beneficiary_snapshot).includes("12345678") && ord.beneficiary_snapshot.account_last4 === "1234");

  const instr = await page.getByTestId("payment-instructions").innerText();
  check("Instrucciones de pago con aviso DEMO, importe y concepto", /no realices transferencias reales/i.test(instr) && instr.includes(ord.reference) && /200,00/.test(instr), instr.replace(/\s+/g, " ").slice(0, 160));
  const due = await page.getByTestId("payment-countdown").innerText();
  check("Cuenta atrás del plazo de pago (2 h)", /^(1:5\d|2:00):\d\d$/.test(due.trim()), due);
  await page.screenshot({ path: `${SHOTS}/22-instrucciones-pago.png`, fullPage: true });

  // Reintento de la misma aceptación: misma orden (idempotente)
  const again = await asUser(clientId, () => db.query("select public.create_order_from_quote($1, $2) id", [quoteId, benId]));
  check("Aceptar dos veces la misma cotización devuelve la misma orden", again.rows[0].id === orderId);

  // =================== Comprobante ===================
  await page.setInputFiles("#proof-file", { name: "falso.png", mimeType: "image/png", buffer: Buffer.from("esto no es una imagen") });
  await page.getByRole("button", { name: "Subir comprobante" }).click();
  await page.getByText("Formato no admitido").waitFor();
  check("Comprobante con firma falsa rechazado", true);
  await page.setInputFiles("#proof-file", { name: "transferencia.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Subir comprobante" }).click();
  await page.getByTestId("order-status").getByText("Comprobante adjuntado").waitFor();
  check("Comprobante subido: estado Comprobante adjuntado", true);
  await page.setInputFiles("#proof-file", { name: "otra-vez.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Subir comprobante" }).click();
  await page.getByText("Ya subiste este mismo comprobante.").waitFor();
  check("Mismo comprobante dos veces en la misma orden rechazado", true);
  const { rows: storedProofs } = await db.query("select count(*)::int n from storage.objects where bucket_id='payment-proofs' and name like $1", [`${clientId}/orders/${orderId}/%`]);
  check("Rechazos no dejan ficheros huérfanos en Storage", storedProofs[0].n === 1, `${storedProofs[0].n} fichero(s)`);
  const proofHref = await page.getByTestId("proofs-list").locator("a").first().getAttribute("href");
  const own = await page.request.get(BASE + proofHref);
  check("El cliente puede ver su comprobante (privado, sin caché)", own.status() === 200 && own.headers()["cache-control"]?.includes("no-store"));
  await page.screenshot({ path: `${SHOTS}/23-comprobante.png`, fullPage: true });

  // Segunda operación: reutilizar el comprobante en otra orden → bloqueado; luego cancelar
  await page.goto(BASE + `/cuenta/enviar?beneficiario=${benId}`);
  await page.fill("#amount", "50");
  await page.getByText("Recibe en Venezuela").waitFor();
  await page.getByRole("button", { name: "Obtener cotización garantizada" }).click();
  await page.waitForURL(/\/cuenta\/cotizaciones\//);
  await page.locator("#accept").click();
  await page.getByRole("button", { name: "Confirmar envío" }).click();
  await page.waitForURL(/\/cuenta\/operaciones\/[0-9a-f-]{36}/);
  const order2 = page.url().split("/").pop();
  await page.setInputFiles("#proof-file", { name: "reciclado.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Subir comprobante" }).click();
  await page.getByText("Este comprobante ya se ha usado en otra operación.").waitFor();
  const { rows: dupAudit } = await db.query("select count(*)::int n from public.audit_logs where action='proof.duplicate_hash' and entity_id=$1", [order2]);
  check("Comprobante reutilizado en otra orden: bloqueado y auditado", dupAudit[0].n >= 1);
  await page.getByRole("button", { name: "Cancelar operación" }).click();
  await page.getByRole("button", { name: "Sí, cancelar" }).click();
  await page.getByTestId("order-status").getByText("Operación cancelada").waitFor();
  check("El cliente cancela una orden pendiente de pago", true);

  // =================== Back Office ===================
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "es-ES" });
  const admin = await adminCtx.newPage();
  admin.on("console", (m) => m.type() === "error" && !expected4xx(m.text()) && consoleErrors.push(`[admin] ${m.text()}`));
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

  await admin.goto(BASE + "/admin/operaciones?cola=revisar-pago");
  const row = admin.locator(`tr[data-order-ref="${ord.reference}"]`);
  await row.waitFor();
  const queues = await admin.getByTestId("order-queues").innerText();
  check("Cola 'Pagos por comprobar' lista la operación", /Pagos por comprobar\s*[1-9]/.test(queues), queues.replace(/\s+/g, " "));
  await admin.screenshot({ path: `${SHOTS}/24-admin-operaciones.png`, fullPage: true });
  await row.getByRole("link").click();
  await admin.waitForURL(`**/admin/operaciones/${orderId}`);

  async function transition(label, expected, reason) {
    await admin.getByRole("button", { name: label }).click();
    if (reason) await admin.fill("#reason", reason);
    await admin.getByTestId("confirm-transition").click();
    await admin.getByTestId("admin-order-status").getByText(expected).waitFor({ timeout: 10000 });
  }
  const adminProof = await admin.request.get(BASE + proofHref);
  check("El personal (MFA) puede abrir el comprobante", adminProof.status() === 200);
  await transition("Pasar a comprobación", "Pago en comprobación");
  // Motivo obligatorio: abrir "Pago no localizado" y comprobar que el campo es requerido
  await admin.getByRole("button", { name: "Pago no localizado" }).click();
  check("Estados sensibles exigen motivo", await admin.locator("#reason[required]").isVisible());
  await admin.getByRole("button", { name: "Volver" }).click();
  await transition("Confirmar fondos recibidos", "Fondos confirmados");
  await transition("Aprobar pago en Venezuela", "Pendiente de ejecución en Venezuela");
  check("Comprobante marcado como aceptado al confirmar fondos",
    (await db.query("select status from public.payment_proofs where order_id=$1", [orderId])).rows.every((r) => r.status === "accepted"));

  await admin.getByRole("button", { name: "Mostrar datos de pago completos" }).click();
  const details = await admin.getByTestId("payout-details").innerText();
  check("Datos de pago completos descifrados en servidor", details.includes("01020123450000001234"), details.replace(/\s+/g, " "));
  const { rows: viewed } = await db.query("select actor_id from public.audit_logs where action='order.payout_details_viewed' and entity_id=$1", [orderId]);
  check("Consulta de datos de pago auditada con autor", viewed.length === 1 && viewed[0].actor_id === adminRow.id);
  await admin.screenshot({ path: `${SHOTS}/25-admin-pago-venezuela.png`, fullPage: true });

  // Registro del pago: sin justificante válido → rechazo; con justificante → payout_sent
  await admin.fill("#bankReference", "VE-0001-E2E");
  await admin.setInputFiles("#payout-file", { name: "malo.pdf", mimeType: "application/pdf", buffer: Buffer.from("no pdf") });
  await admin.getByRole("button", { name: "Registrar pago realizado" }).click();
  await admin.getByText("Formato no admitido").waitFor();
  check("Justificante de pago con firma falsa rechazado", true);
  await admin.setInputFiles("#payout-file", { name: "pago-bdv.jpg", mimeType: "image/jpeg", buffer: jpg });
  await admin.getByRole("button", { name: "Registrar pago realizado" }).click();
  await admin.getByTestId("admin-order-status").getByText("Transferencia realizada").waitFor({ timeout: 10000 });
  const { rows: [po] } = await db.query("select bank_reference, uploaded_by, storage_path from public.payout_proofs where order_id=$1", [orderId]);
  check("Pago en Venezuela registrado con justificante y autor", po?.bank_reference === "VE-0001-E2E" && po.uploaded_by === adminRow.id);
  await transition("Confirmar beneficiario pagado", "Beneficiario pagado");
  await transition("Completar operación", "Operación completada");
  await admin.screenshot({ path: `${SHOTS}/26-admin-completada.png`, fullPage: true });

  // Inmutabilidad del historial (ni siquiera el rol de servicio de la app puede alterarlo)
  let immutable = false;
  try {
    await asUser(adminRow.id, () => db.query("update public.order_status_history set reason='x' where order_id=$1", [orderId]), "aal2");
    immutable = (await db.query("select count(*)::int n from public.order_status_history where order_id=$1 and reason='x'", [orderId])).rows[0].n === 0;
  } catch {
    immutable = true;
  }
  check("Historial de estados inmutable para el personal", immutable);

  // =================== Cliente: seguimiento y notificaciones ===================
  await page.goto(BASE + `/cuenta/operaciones/${orderId}`);
  await page.getByTestId("order-status").getByText("Operación completada").waitFor();
  const timeline = await page.getByTestId("order-timeline").locator("li").count();
  check("Seguimiento del cliente con todo el historial", timeline === 9, `${timeline} pasos`);
  const payoutHref = await page.getByRole("link", { name: "Ver justificante" }).getAttribute("href");
  const payoutFile = await page.request.get(BASE + payoutHref);
  check("El cliente ve el justificante del pago en Venezuela", payoutFile.status() === 200 && payoutFile.headers()["content-type"] === "image/jpeg");
  await page.screenshot({ path: `${SHOTS}/27-cliente-completada.png`, fullPage: true });

  const unread = Number(await page.getByTestId("unread-count").innerText());
  check("Contador de notificaciones sin leer", unread >= 8, `${unread}`);
  await page.goto(BASE + "/cuenta/notificaciones");
  const notif = await page.getByTestId("notifications-list").innerText();
  check("Notificaciones de cada cambio de estado", /Fondos confirmados/i.test(notif) && /completad/i.test(notif));
  await page.screenshot({ path: `${SHOTS}/28-notificaciones.png`, fullPage: true });
  await page.getByRole("button", { name: "Marcar todas como leídas" }).click();
  await page.getByText("Estás al día.").waitFor();
  check("Marcar todas como leídas", (await page.getByTestId("unread-count").count()) === 0);
  await page.goto(BASE + "/cuenta/operaciones");
  check("Listado de operaciones del cliente", (await page.getByTestId("orders-list").locator("li").count()) === 2);

  // =================== Controles de acceso ===================
  const otherCtx = await browser.newContext();
  const other = await otherCtx.newPage();
  const anon = await other.request.get(BASE + proofHref);
  check("Anónimo no puede abrir comprobantes", anon.status() === 401);
  const forged = await page.request.get(`${BASE}/api/orders/file?bucket=kyc-documents&path=${encodeURIComponent(po.storage_path)}`);
  check("Visor rechaza buckets no permitidos", forged.status() === 400);
  const payAsClient = await page.request.post(`${BASE}/api/admin/orders/${orderId}/payout`, { multipart: { version: "1", bankReference: "XXXX", paidAt: "2026-01-01T10:00", file: { name: "a.png", mimeType: "image/png", buffer: png2 } } });
  check("Un cliente no puede registrar pagos (403)", payAsClient.status() === 403);
  const proofOnOther = await page.request.post(`${BASE}/api/orders/${orderId}/proof`, { multipart: { file: { name: "a.png", mimeType: "image/png", buffer: png2 } } });
  check("No se admiten comprobantes en una orden completada", proofOnOther.status() === 409);
  await otherCtx.close();

  const cron = await fetch(`${BASE}/api/cron/maintenance`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }).then((r) => r.json());
  check("Cron de mantenimiento caduca órdenes impagadas", cron.ok === true && typeof cron.expiredOrders === "number", JSON.stringify(cron));

  check("Sin errores de consola", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (e) {
  check("Ejecución sin excepciones", false, e.message.split("\n")[0]);
} finally {
  await browser.close();
  await db.end();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones superadas`);
process.exit(failed.length ? 1 : 0);
