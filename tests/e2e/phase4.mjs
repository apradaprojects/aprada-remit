/**
 * E2E de la Fase 4 (Back Office financiero) en navegador real contra la app en local.
 *   node --env-file=.env.local tests/e2e/phase4.mjs [baseUrl] [carpetaCapturas]
 * Requiere al menos una operación pagada (ejecutar antes tests/e2e/phase3.mjs).
 * Recorre: panel con vistas día/semana/mes, tesorería (alta de cuenta con saldo inicial,
 * compra de liquidez VES, gasto bancario y retrocesión, conciliación que cuadra y que no),
 * contabilidad (cuadre tesorería ↔ libro mayor, sumas y saldos, rentabilidad, diario),
 * ficha de operación con reserva consumida e incidencias (abrir, investigar, resolver, cerrar).
 */
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import pg from "pg";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? "/tmp/shots4";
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
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✔" : "✘"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const sys = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const db = new pg.Client({ connectionString: DB_URL });
await db.connect();

// ---------- Preparación ----------
const adminPassword = `${randomBytes(9).toString("base64url")}Aa9`;
const { data: adminRow } = await sys.from("users").select("id").ilike("email", ADMIN_EMAIL).single();
await sys.auth.admin.updateUserById(adminRow.id, { password: adminPassword });
const { data: factors } = await sys.auth.admin.mfa.listFactors({ userId: adminRow.id });
for (const f of factors?.factors ?? []) await sys.auth.admin.mfa.deleteFactor({ userId: adminRow.id, id: f.id });
const { rows: [paid] } = await db.query(
  "select o.id, o.reference from public.remittance_orders o join public.commissions c on c.order_id = o.id order by c.recognized_at desc limit 1");
if (!paid) throw new Error("Ejecuta antes tests/e2e/phase3.mjs (hace falta una operación pagada)");

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const consoleErrors = [];
const tag = Date.now().toString(36).toUpperCase();
const num = (s) => Number(s.replace(/[^\d,-]/g, "").replace(",", "."));
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "es-ES" });
  const admin = await ctx.newPage();
  admin.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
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

  // =================== Panel ===================
  await admin.getByText("Ingresos EUR por periodo").waitFor();
  check("Panel: gráficos de ingresos y operaciones", (await admin.locator(".recharts-surface").count()) >= 3);
  await admin.screenshot({ path: `${SHOTS}/31-panel-dias.png`, fullPage: true });
  await admin.getByRole("link", { name: "Semanas (12)" }).click();
  await admin.waitForURL("**/admin?vista=semana");
  await admin.getByText(/sem\. \d\d\/\d\d/).first().waitFor();
  check("Panel: vista semanal", true);
  await admin.getByRole("link", { name: "Meses (12)" }).click();
  await admin.waitForURL("**/admin?vista=mes");
  await admin.getByText(/^[a-zé]{3,4}\.? \d{2}$/i).first().waitFor();
  check("Panel: vista mensual", (await admin.locator(".recharts-surface").count()) >= 3);
  await admin.screenshot({ path: `${SHOTS}/32-panel-meses.png`, fullPage: true });

  // =================== Tesorería ===================
  await admin.goto(BASE + "/admin/tesoreria");
  const vesBefore = num(await admin.getByTestId("available-VES").innerText());
  const accName = `Operativa EUR ${tag}`;
  await admin.fill("#ac-name", accName);
  await admin.fill("#ac-bank", "Banco E2E");
  await admin.selectOption("#ac-currency", "EUR");
  await admin.selectOption("#ac-purpose", "operating");
  await admin.fill("#ac-opening", "1000");
  await admin.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await admin.getByText("Cuenta creada.").waitFor();
  await admin.goto(BASE + "/admin/tesoreria");
  const accRow = admin.locator(`tr[data-account="${accName}"]`);
  check("Alta de cuenta con saldo inicial", /1\.?000,00/.test(await accRow.innerText()));
  const { rows: [acc] } = await db.query("select id from public.bank_accounts where name = $1", [accName]);
  const { rows: [opening] } = await db.query("select count(*)::int n from public.ledger_transactions where description = $1", [`Saldo inicial · ${accName} [${acc.id.slice(0, 8)}]`]);
  check("Asiento de apertura generado", opening.n === 1);

  const { rows: [ves] } = await db.query("select id from public.bank_accounts where name = 'Pagos VES (DEMO)'");
  await admin.selectOption("#lp-from", acc.id);
  await admin.fill("#lp-out", "300");
  await admin.selectOption("#lp-to", ves.id);
  await admin.fill("#lp-in", "17400");
  check("Tasa implícita calculada en vivo", /58/.test(await admin.getByTestId("purchase-rate").innerText()));
  await admin.fill("#lp-desc", `Compra P2P ${tag}`);
  await admin.getByRole("button", { name: "Registrar compra de liquidez" }).click();
  await admin.getByText("Compra de liquidez registrada.").waitFor();
  await admin.goto(BASE + "/admin/tesoreria");
  const vesAfter = num(await admin.getByTestId("available-VES").innerText());
  check("Compra de liquidez suma VES disponibles", Math.round((vesAfter - vesBefore) * 100) === 1740000, `${vesBefore} → ${vesAfter}`);

  await admin.selectOption("#mv-account", acc.id);
  await admin.selectOption("#mv-kind", "bank_fee");
  await admin.fill("#mv-amount", "5000");
  await admin.fill("#mv-desc", "Cargo que deja la cuenta en negativo");
  await admin.getByRole("button", { name: "Registrar movimiento" }).click();
  await admin.getByText("Saldo insuficiente").waitFor();
  check("Sin saldo negativo salvo autorización", true);
  await admin.fill("#mv-amount", "2,50");
  await admin.fill("#mv-desc", `Comisión mantenimiento ${tag}`);
  await admin.fill("#mv-order", paid.reference);
  await admin.getByRole("button", { name: "Registrar movimiento" }).click();
  await admin.getByText("Movimiento registrado.").waitFor();
  check("Gasto bancario imputado a una operación", true);
  await admin.goto(BASE + `/admin/tesoreria?cuenta=${acc.id}`);
  const feeRow = admin.getByTestId("movements").locator("tr", { hasText: `Comisión mantenimiento ${tag}` });
  await feeRow.getByRole("button", { name: "Retroceder" }).click();
  await feeRow.getByLabel("Motivo de la retrocesión").fill("Cargo duplicado");
  await feeRow.getByRole("button", { name: "OK" }).click();
  await feeRow.getByText("Retrocedido").waitFor();
  await admin.goto(BASE + `/admin/tesoreria?cuenta=${acc.id}`);
  const movs = await admin.getByTestId("movements").innerText();
  check("Retrocesión registrada (el original no se borra)", movs.includes("Retrocesión: Cargo duplicado") && movs.includes(`Comisión mantenimiento ${tag}`));
  await admin.screenshot({ path: `${SHOTS}/33-tesoreria.png`, fullPage: true });

  await admin.selectOption("#rc-account", acc.id);
  await admin.fill("#rc-balance", "700");
  await admin.getByRole("button", { name: "Conciliar" }).click();
  await admin.getByText("Conciliación correcta").waitFor();
  await admin.selectOption("#rc-account", acc.id);
  await admin.fill("#rc-balance", "690");
  await admin.getByRole("button", { name: "Conciliar" }).click();
  await admin.getByText(/Diferencia de -10/).waitFor();
  check("Conciliación: cuadra con 700 y detecta −10", true);

  // =================== Contabilidad ===================
  await admin.goto(BASE + "/admin/contabilidad");
  const lc = await admin.getByTestId("ledger-check").innerText();
  check("Tesorería y libro mayor cuadran en las tres monedas", lc.includes("Tesorería y contabilidad cuadran"), lc.replace(/\s+/g, " ").slice(0, 200));
  const tb = await admin.getByTestId("trial-balance").innerText();
  check("Balance de sumas y saldos con bancos, fondos de clientes e ingresos", tb.includes("1010.VES") && tb.includes("4000.EUR") && tb.includes("1900.EUR"));
  const prof = admin.getByTestId("profitability").locator("tr", { hasText: paid.reference });
  check("Rentabilidad de la operación pagada (sin el gasto retrocedido)", (await prof.count()) === 1 && /\t0,00\s€/.test(await prof.innerText()));
  const journal = await admin.getByTestId("journal").innerText();
  check("Diario con compra de liquidez y retrocesión", journal.includes("Compra de liquidez") && journal.includes("Retrocesión de"));
  await admin.screenshot({ path: `${SHOTS}/34-contabilidad.png`, fullPage: true });

  // =================== Ficha de operación ===================
  await admin.goto(BASE + `/admin/operaciones/${paid.id}`);
  const fin = await admin.getByTestId("order-finance").innerText();
  check("Ficha: reserva VES consumida, movimientos y beneficio", fin.includes("Pagado") && fin.includes("Fondos de cliente") && fin.includes("Pago a beneficiario") && fin.includes("Beneficio"));

  // =================== Incidencias ===================
  await admin.getByRole("link", { name: "Abrir incidencia" }).click();
  await admin.waitForURL("**/admin/incidencias?orden=*");
  check("Abrir incidencia desde la operación precarga la referencia", (await admin.inputValue("#in-order")) === paid.reference);
  await admin.fill("#in-title", `Beneficiario no reconoce el pago ${tag}`);
  await admin.selectOption("#in-category", "payout");
  await admin.selectOption("#in-severity", "high");
  await admin.fill("#in-desc", "El beneficiario indica que no ha recibido los bolívares.");
  await admin.getByRole("button", { name: "Abrir incidencia" }).click();
  await admin.waitForURL(/\/admin\/incidencias\/[0-9a-f-]{36}/);
  await admin.getByTestId("incident-status").getByText("Abierta").waitFor();
  await admin.selectOption("#up-status", "investigating");
  await admin.fill("#up-note", "Solicitado justificante al banco");
  await admin.getByRole("button", { name: "Guardar" }).click();
  await admin.getByTestId("incident-status").getByText("En investigación").waitFor();
  await admin.selectOption("#up-status", "resolved");
  await admin.fill("#up-note", "corto");
  await admin.getByRole("button", { name: "Guardar" }).click();
  await admin.getByText("Describe la resolución").waitFor();
  check("Resolver exige explicar la solución", true);
  await admin.selectOption("#up-status", "resolved");
  await admin.fill("#up-note", "El banco confirmó el abono; el beneficiario lo ha verificado.");
  await admin.getByRole("button", { name: "Guardar" }).click();
  await admin.getByTestId("incident-status").getByText("Resuelta").waitFor();
  await admin.selectOption("#up-status", "closed");
  await admin.getByRole("button", { name: "Guardar" }).click();
  await admin.getByTestId("incident-status").getByText("Cerrada").waitFor();
  const ev = await admin.getByTestId("incident-events").locator("li").count();
  check("Incidencia abierta → investigación → resuelta → cerrada con historial", ev === 4, `${ev} eventos`);
  check("Incidencia cerrada no admite cambios", (await admin.getByTestId("incident-update").count()) === 0);
  await admin.screenshot({ path: `${SHOTS}/35-incidencia.png`, fullPage: true });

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
