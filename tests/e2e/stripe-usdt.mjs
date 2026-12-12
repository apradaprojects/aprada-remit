/**
 * E2E de cobro en USDT y pago con tarjeta (Stripe, modo prueba) en navegador real contra la app en local.
 *   node --env-file=.env.local tests/e2e/stripe-usdt.mjs [baseUrl] [carpetaCapturas]
 * Recorre: Back Office crea comisión y tasa EUR → USDT (borrador → activación), wallet USDT de la empresa,
 * cuenta de cobros con tarjeta y compra de liquidez EUR → USDT; el cliente da de alta un beneficiario con
 * wallet TRON, la calculadora pública y la cotización en USDT, confirma por transferencia y sube comprobante;
 * el personal confirma fondos, ve la wallet completa y registra el hash; contabilidad cuadrada.
 * Stripe: sin claves de prueba configuradas la tarjeta aparece como no disponible (no se inventa nada).
 */
import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import pg from "pg";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? "/tmp/shots-usdt";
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
/** Dirección TRON aleatoria con checksum válido (base58check, prefijo 0x41). */
function randomTronAddress() {
  const payload = Buffer.concat([Buffer.from([0x41]), randomBytes(20)]);
  const sha = (b) => createHash("sha256").update(b).digest();
  const full = Buffer.concat([payload, sha(sha(payload)).subarray(0, 4)]);
  const ALPHA = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = BigInt("0x" + full.toString("hex"));
  let out = "";
  while (n > 0n) { out = ALPHA[Number(n % 58n)] + out; n /= 58n; }
  return out;
}
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✔" : "✘"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const sys = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const db = new pg.Client({ connectionString: DB_URL });
await db.connect();

const adminPassword = `${randomBytes(9).toString("base64url")}Aa9`;
const { data: adminRow } = await sys.from("users").select("id").ilike("email", ADMIN_EMAIL).single();
await sys.auth.admin.updateUserById(adminRow.id, { password: adminPassword });
const { data: factors } = await sys.auth.admin.mfa.listFactors({ userId: adminRow.id });
for (const f of factors?.factors ?? []) await sys.auth.admin.mfa.deleteFactor({ userId: adminRow.id, id: f.id });

const tag = Date.now().toString(36).toUpperCase();
const wallet = randomTronAddress();
const rnd = () => ({ r: randomBytes(1)[0], g: randomBytes(1)[0], b: randomBytes(1)[0] });
const png = await sharp({ create: { width: 300, height: 190, channels: 3, background: rnd() } }).png().toBuffer();
const jpg = await sharp({ create: { width: 300, height: 191, channels: 3, background: rnd() } }).jpeg().toBuffer();
const num = (s) => Number(s.replace(/[^\d,-]/g, "").replace(",", "."));

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const consoleErrors = [];
try {
  // =================== Back Office: tasa, wallet, cuenta de tarjetas, liquidez ===================
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "es-ES" });
  const admin = await adminCtx.newPage();
  // El hash con formato inválido provoca un 422 a propósito
  admin.on("console", (m) => m.type() === "error" && !/Failed to load resource: .* 422/.test(m.text()) && consoleErrors.push(`[admin] ${m.text()}`));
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
  await admin.getByText("EUR → USDT").first().waitFor();
  check("Panel muestra los pares → USDT", true);

  await admin.goto(BASE + "/admin/tasas");
  await admin.fill("#fee-name", `USDT E2E ${tag}`);
  await admin.selectOption("#fee-currency", "EUR");
  await admin.selectOption("#fee-payout", "USDT");
  await admin.fill("#fee-fixed", "2");
  await admin.fill("#fee-percent", "1");
  await admin.fill("#fee-min", "3");
  await admin.fill("#fee-minsend", "20");
  await admin.fill("#fee-maxsend", "3000");
  await admin.getByRole("button", { name: "Crear comisión" }).click();
  await admin.getByText("Comisión creada.", { exact: false }).waitFor();
  const { rows: [fee] } = await db.query("select id, payout_currency from public.fees where name = $1", [`USDT E2E ${tag}`]);
  check("Comisión EUR → USDT creada desde el Back Office", fee?.payout_currency === "USDT");

  await admin.goto(BASE + "/admin/tasas");
  await admin.selectOption("#rate-currency", "EUR");
  await admin.selectOption("#rate-payout", "USDT");
  await admin.selectOption("#rate-mode", "manual");
  await admin.fill("#rate-rate", "1.05");
  await admin.selectOption("#rate-fee", fee.id);
  const scen = await admin.getByTestId("rate-scenarios").innerText();
  check("Escenarios de la tasa en USDT", /USDT/.test(scen) && /1 EUR = 1,05 USDT/.test(scen), scen.replace(/\s+/g, " "));
  await admin.getByRole("button", { name: "Crear tasa en borrador" }).click();
  await admin.getByText("Tasa creada en borrador", { exact: false }).waitFor();
  const { rows: [rate] } = await db.query("select id, status from public.commercial_rates where fee_id = $1", [fee.id]);
  check("Tasa EUR → USDT creada en borrador (no se activa sola)", rate?.status === "draft");
  await admin.goto(BASE + "/admin/tasas");
  const rateRow = admin.locator(`tr[data-rate-id="${rate.id}"]`);
  await rateRow.getByRole("button", { name: "Activar" }).click();
  await rateRow.getByText(/Tasa activada|Confirmo la desviación/).waitFor();
  if (await rateRow.getByText("Confirmo la desviación").isVisible()) {
    await rateRow.getByText("Confirmo la desviación").click();
    await rateRow.getByRole("button", { name: "Activar" }).click();
    await rateRow.getByText("Tasa activada.").waitFor();
  }
  await admin.goto(BASE + "/admin/tasas");
  const card = await admin.getByTestId("active-rate-EUR-USDT").innerText();
  check("Tarjeta de tasa activa EUR → USDT", /1,05/.test(card) && /USDT/.test(card), card.replace(/\s+/g, " ").slice(0, 120));
  await admin.screenshot({ path: `${SHOTS}/41-tasas-usdt.png`, fullPage: true });

  await admin.goto(BASE + "/admin/tesoreria");
  await admin.fill("#wl-name", `Wallet TRON ${tag}`);
  await admin.selectOption("#wl-network", "TRON");
  await admin.fill("#wl-masked", "TXyz…9AbC");
  await admin.fill("#wl-opening", "0");
  await admin.getByRole("button", { name: "Crear wallet" }).click();
  await admin.getByText("Wallet USDT creada.").waitFor();
  const { rows: [wl] } = await db.query("select id, currency, crypto_network, purpose from public.bank_accounts where name = $1", [`Wallet TRON ${tag}`]);
  check("Wallet USDT de la empresa creada (red TRON, pagos)", wl?.currency === "USDT" && wl.crypto_network === "TRON" && wl.purpose === "payout");

  await admin.fill("#ca-name", `Stripe EUR ${tag}`);
  await admin.selectOption("#ca-currency", "EUR");
  await admin.getByRole("button", { name: "Crear cuenta de tarjetas" }).click();
  await admin.getByText("Cuenta de cobros con tarjeta creada.").waitFor();
  const { rows: [ca] } = await db.query("select collection_channel, show_in_payment_instructions from public.bank_accounts where name = $1", [`Stripe EUR ${tag}`]);
  check("Cuenta de cobros con tarjeta (no aparece en instrucciones de transferencia)", ca?.collection_channel === "card" && ca.show_in_payment_instructions === false);

  // Compra de liquidez EUR → USDT desde una cuenta de liquidez propia de la prueba
  await admin.fill("#ac-name", `Liquidez EUR ${tag}`);
  await admin.fill("#ac-bank", "Banco E2E");
  await admin.selectOption("#ac-currency", "EUR");
  await admin.selectOption("#ac-purpose", "liquidity");
  await admin.fill("#ac-opening", "300");
  await admin.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await admin.getByText("Cuenta creada.").waitFor();
  const { rows: [eurAcc] } = await db.query("select id from public.bank_accounts where name = $1", [`Liquidez EUR ${tag}`]);
  await admin.goto(BASE + "/admin/tesoreria");
  await admin.selectOption("#lp-from", eurAcc.id);
  await admin.fill("#lp-out", "150");
  await admin.selectOption("#lp-to", wl.id);
  await admin.fill("#lp-in", "159");
  const implied = await admin.getByTestId("purchase-rate").innerText();
  check("Tasa implícita en USDT", /1,06/.test(implied) && /USDT/.test(implied), implied);
  await admin.getByRole("button", { name: "Registrar compra de liquidez" }).click();
  await admin.getByText("Compra de liquidez registrada.").waitFor();
  await admin.goto(BASE + "/admin/tesoreria");
  const usdtAvail = num(await admin.getByTestId("available-USDT").innerText());
  check("Disponible USDT refleja la compra", usdtAvail >= 159, String(usdtAvail));
  await admin.screenshot({ path: `${SHOTS}/42-tesoreria-usdt.png`, fullPage: true });

  // =================== Calculadora pública ===================
  const pub = await browser.newPage({ locale: "es-ES" });
  pub.on("console", (m) => m.type() === "error" && consoleErrors.push(`[público] ${m.text()}`));
  await pub.goto(BASE + "/");
  await pub.getByLabel("Moneda que recibe").selectOption("USDT");
  await pub.getByText(/1 EUR = 1,05 USDT/).waitFor();
  const recv = await pub.locator("[aria-live=polite]").first().innerText();
  check("Calculadora pública en USDT (100 € → 101,85 USDT)", /101,85 USDT/.test(recv), recv);
  await pub.screenshot({ path: `${SHOTS}/43-calculadora-usdt.png`, fullPage: true });
  await pub.close();

  // =================== Cliente: beneficiario con wallet y envío en USDT ===================
  const clientCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
  const page = await clientCtx.newPage();
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(`[cliente] ${m.text()}`));
  const clientEmail = `cliente-usdt-${Date.now()}@example.test`;
  await page.goto(BASE + "/registro");
  await page.fill("#firstName", "Marta");
  await page.fill("#lastName", "Pérez");
  await page.fill("#email", clientEmail);
  await page.fill("#phone", "+34 633 444 555");
  await page.fill("#password", "ClaveSegura2026");
  await page.getByText("Acepto los términos y condiciones").click();
  await page.getByText("Acepto la política de privacidad").click();
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.waitForURL("**/cuenta", { timeout: 15000 });
  const { data: clientRow } = await sys.from("users").select("id").eq("email", clientEmail).single();
  await db.query("update public.users set kyc_status = 'approved' where id = $1", [clientRow.id]);

  await page.goto(BASE + "/cuenta/beneficiarios/nuevo");
  await page.fill("#firstName", "Andrés");
  await page.fill("#lastName", "Pérez");
  await page.fill("#documentNumber", "18765432");
  await page.getByText("Wallet USDT").click();
  await page.selectOption("#cryptoNetwork", "TRON");
  await page.fill("#walletAddress", wallet.slice(0, -1) + (wallet.endsWith("a") ? "b" : "a"));
  await page.getByText("He revisado los datos", { exact: false }).click();
  await page.getByText("La dirección es de la red indicada", { exact: false }).click();
  await page.getByRole("button", { name: "Guardar beneficiario" }).click();
  await page.locator("#walletAddress[aria-invalid=true]").waitFor();
  check("Wallet con checksum erróneo rechazada", true);
  await page.fill("#walletAddress", wallet);
  // Tras un error el formulario se repinta: sin confirmar la red no se guarda
  const netBox = page.locator("label", { hasText: "La dirección es de la red indicada" }).getByRole("checkbox");
  if ((await netBox.getAttribute("aria-checked")) === "true" || (await netBox.getAttribute("data-state")) === "checked") await netBox.click();
  const revBox = page.locator("label", { hasText: "He revisado los datos" }).getByRole("checkbox");
  if ((await revBox.getAttribute("data-state")) !== "checked" && (await revBox.getAttribute("aria-checked")) !== "true") await revBox.click();
  await page.getByRole("button", { name: "Guardar beneficiario" }).click();
  await page.getByText("Confirma la red: un envío a otra red se pierde.").waitFor();
  check("Exige confirmar la red de la wallet", true);
  await page.fill("#walletAddress", wallet);
  await page.locator("label", { hasText: "La dirección es de la red indicada" }).getByRole("checkbox").click();
  const revBox2 = page.locator("label", { hasText: "He revisado los datos" }).getByRole("checkbox");
  if ((await revBox2.getAttribute("data-state")) !== "checked" && (await revBox2.getAttribute("aria-checked")) !== "true") await revBox2.click();
  await page.getByRole("button", { name: "Guardar beneficiario" }).click();
  await page.waitForURL(/\/cuenta\/beneficiarios(\/[0-9a-f-]{36})?(\?.*)?$/, { timeout: 15000 });
  const { rows: [ba] } = await db.query(
    `select a.payout_method, a.crypto_network, a.wallet_address_hint, a.wallet_address_enc
       from public.beneficiary_accounts a join public.beneficiaries b on b.id = a.beneficiary_id
      where b.user_id = $1 and a.is_current`, [clientRow.id]);
  check("Beneficiario con wallet TRON: dirección cifrada, solo pista visible",
    ba?.payout_method === "crypto_wallet" && ba.crypto_network === "TRON" && ba.wallet_address_hint === `${wallet.slice(0, 6)}…${wallet.slice(-4)}` && !String(ba.wallet_address_enc).includes(wallet),
    `${ba?.wallet_address_hint}`);

  await page.goto(BASE + "/cuenta/enviar");
  await page.fill("#amount", "100");
  await page.getByText("A una wallet en red TRON o Ethereum").click();
  await page.getByText(/101,85 USDT/).first().waitFor();
  check("Envío: vista previa en USDT", true);
  await page.getByRole("button", { name: "Obtener cotización garantizada" }).click();
  await page.waitForURL(/\/cuenta\/cotizaciones\/[0-9a-f-]{36}/);
  const quoteText = await page.locator("main").innerText();
  check("Cotización garantizada en USDT", /101,85 USDT/.test(quoteText));
  const cardRadio = page.locator('input[name="paymentMethod"][value="card"]');
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY);
  check(stripeConfigured ? "Tarjeta disponible con claves de prueba" : "Sin claves de Stripe la tarjeta aparece como no disponible",
    (await cardRadio.isDisabled()) === !stripeConfigured);
  await page.screenshot({ path: `${SHOTS}/44-cotizacion-usdt.png`, fullPage: true });
  await page.locator("#accept").click();
  await page.getByRole("button", { name: "Confirmar envío" }).click();
  await page.waitForURL(/\/cuenta\/operaciones\/[0-9a-f-]{36}/);
  const orderId = page.url().split("/").pop().split("?")[0];
  const { rows: [ord] } = await db.query("select reference, payout_currency, payment_method, receive_amount, beneficiary_snapshot from public.remittance_orders where id = $1", [orderId]);
  check("Orden en USDT por transferencia, snapshot sin la dirección completa",
    ord.payout_currency === "USDT" && ord.payment_method === "bank_transfer" && !JSON.stringify(ord.beneficiary_snapshot).includes(wallet),
    `${ord.receive_amount} ${ord.payout_currency}`);
  await page.setInputFiles("#proof-file", { name: "transferencia.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Subir comprobante" }).click();
  await page.getByTestId("order-status").getByText("Comprobante adjuntado").waitFor();
  await page.screenshot({ path: `${SHOTS}/45-operacion-usdt-cliente.png`, fullPage: true });

  // =================== Back Office: confirmar, revelar wallet y registrar hash ===================
  await admin.goto(BASE + `/admin/operaciones/${orderId}`);
  async function transition(label, expected) {
    await admin.getByRole("button", { name: label }).click();
    await admin.getByTestId("confirm-transition").click();
    await admin.getByTestId("admin-order-status").getByText(expected).waitFor({ timeout: 10000 });
  }
  await transition("Pasar a comprobación", "Pago en comprobación");
  await transition("Confirmar fondos recibidos", "Fondos confirmados");
  await transition(/Aprobar pago/, "Pendiente de ejecución");
  const { rows: [res] } = await db.query("select r.amount, a.currency from public.liquidity_reservations r join public.bank_accounts a on a.id = r.bank_account_id where r.order_id = $1 and r.status = 'active'", [orderId]);
  check("Reserva de liquidez en la wallet USDT", res?.currency === "USDT" && Number(res.amount) === Number(ord.receive_amount));
  await admin.getByRole("button", { name: "Mostrar datos de pago completos" }).click();
  const details = await admin.getByTestId("payout-details").innerText();
  check("El personal ve la wallet completa (descifrada en servidor)", details.includes(wallet), details.replace(/\s+/g, " ").slice(0, 120));
  await admin.fill("#bankReference", "VE-NO-ES-UN-HASH");
  await admin.setInputFiles("#payout-file", { name: "tx.jpg", mimeType: "image/jpeg", buffer: jpg });
  await admin.getByRole("button", { name: "Registrar pago realizado" }).click();
  await admin.getByText(/hash/i).last().waitFor();
  check("Hash con formato inválido rechazado", (await db.query("select count(*)::int n from public.payout_proofs where order_id=$1", [orderId])).rows[0].n === 0);
  const hash = randomBytes(32).toString("hex").toUpperCase();
  await admin.fill("#bankReference", hash);
  await admin.setInputFiles("#payout-file", { name: "tx.jpg", mimeType: "image/jpeg", buffer: jpg });
  await admin.getByRole("button", { name: "Registrar pago realizado" }).click();
  await admin.getByTestId("admin-order-status").getByText("Transferencia realizada").waitFor({ timeout: 10000 });
  const { rows: [po] } = await db.query("select bank_reference from public.payout_proofs where order_id=$1", [orderId]);
  check("Hash TRON registrado en minúsculas", po?.bank_reference === hash.toLowerCase());
  check("Enlace al explorador de bloques", (await admin.locator(`a[href="https://tronscan.org/#/transaction/${hash.toLowerCase()}"]`).count()) >= 1);
  await admin.screenshot({ path: `${SHOTS}/46-admin-pago-usdt.png`, fullPage: true });

  const { rows: [ledger] } = await db.query(
    `select coalesce(sum(case when e.side='debit' then e.amount else -e.amount end), 0) bal
       from public.ledger_entries e where e.account_code = '1020.USDT'`);
  const { rows: [treas] } = await db.query("select sum(current_balance) s from public.bank_account_balances where currency='USDT'");
  check("Libro mayor 1020.USDT = saldo de tesorería USDT", Number(ledger.bal) === Number(treas.s), `${ledger.bal} vs ${treas.s}`);

  await page.goto(BASE + `/cuenta/operaciones/${orderId}`);
  await page.getByTestId("order-status").waitFor();
  check("El cliente ve el envío USDT con enlace al explorador",
    (await page.locator(`a[href="https://tronscan.org/#/transaction/${hash.toLowerCase()}"]`).count()) === 1);
  await page.screenshot({ path: `${SHOTS}/47-cliente-usdt-enviado.png`, fullPage: true });

  // =================== Vista del cliente (solo lectura, auditada) ===================
  await admin.goto(BASE + "/admin");
  await admin.getByTestId("client-view-shortcuts").getByRole("link", { name: "Ver como cliente" }).click();
  await admin.waitForURL("**/admin/vista-cliente");
  await admin.fill("input[name=q]", ord.reference);
  await admin.getByRole("button", { name: "Buscar" }).click();
  await admin.waitForURL(`**/admin/clientes/${clientRow.id}/vista?op=${orderId}`);
  await admin.getByTestId("client-view-banner").waitFor();
  const timelineText = await admin.getByTestId("client-view-timeline").innerText();
  check("Vista del cliente desde el panel: busca por referencia y abre su operación",
    /Transferencia realizada/.test(timelineText) && (await admin.getByTestId("client-view-kyc").innerText()).length > 0, timelineText.replace(/\s+/g, " ").slice(0, 100));
  const viewText = await admin.getByTestId("client-view").innerText();
  check("Vista del cliente sin datos internos (ni wallet completa ni margen)", !viewText.includes(wallet) && !/margen/i.test(viewText));
  check("Vista del cliente sin acciones (botón de envío deshabilitado, sin formularios)",
    (await admin.getByTestId("client-view").locator("form").count()) === 0 && (await admin.getByTestId("client-view").getByRole("button", { name: "Nuevo envío" }).isDisabled()));
  const { rows: audits } = await db.query("select actor_id from public.audit_logs where action = 'client.view_as' and entity_id = $1", [clientRow.id]);
  check("Cada apertura queda en la auditoría con el autor", audits.length >= 1 && audits.every((a) => a.actor_id === adminRow.id), `${audits.length} registro(s)`);
  await admin.screenshot({ path: `${SHOTS}/48-vista-cliente.png`, fullPage: true });
  await admin.goto(BASE + "/admin/vista-cliente?q=" + encodeURIComponent(clientEmail.split("@")[0]));
  await admin.waitForURL(`**/admin/clientes/${clientRow.id}/vista`);
  check("Búsqueda por email abre la vista del cliente", true);

  check("Sin errores de consola", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (e) {
  check("Ejecución sin excepciones", false, e.message.split("\n")[0]);
  for (const ctx of browser.contexts()) for (const pg2 of ctx.pages()) {
    const alert = await pg2.locator("[role=alert]").allInnerTexts().catch(() => []);
    if (alert.length) console.log("Alertas:", pg2.url(), alert.join(" | "));
    await pg2.screenshot({ path: `${SHOTS}/error-${Date.now()}.png`, fullPage: true }).catch(() => {});
  }
} finally {
  await browser.close();
  await db.end();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones superadas`);
process.exit(failed.length ? 1 : 0);
