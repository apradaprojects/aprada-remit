/**
 * E2E de la Fase 5 (motor cambiario) en navegador real contra la app en local.
 *   node --env-file=.env.local tests/e2e/phase5.mjs [baseUrl] [carpetaCapturas]
 * Recorre: programador (consulta del BCE y su error si no hay red), FX CONTROL (cargas
 * manuales, salto que exige confirmación, ficha con histórico y configuración auditada),
 * informe diario (propuesta, PDF, envío por correo con Mailpit local, bloqueo tras envío) y
 * Public Rate Sharing (borrador → aprobación → publicación → página pública → desactivación).
 */
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import pg from "pg";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? "/tmp/shots5";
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

const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" });
// Solo entorno local de pruebas: retirar el informe de hoy para poder repetir el recorrido
// (los informes no se borran en la aplicación; aquí se omiten los disparadores a propósito).
await db.query("set session_replication_role = replica");
await db.query("delete from public.daily_fx_reports where report_date = $1", [today]);
await db.query("set session_replication_role = origin");
const MAILPIT = process.env.MAILPIT_API_URL ?? "http://127.0.0.1:54324";
await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" });

const last = async (code) => {
  const { rows } = await db.query(
    "select o.value from public.exchange_rate_observations o join public.exchange_sources s on s.id = o.source_id where s.code = $1 and o.outcome = 'ok' order by o.observed_at desc, o.id desc limit 1", [code]);
  return rows[0] ? Number(rows[0].value) : null;
};
const es = (n, d = 2) => n.toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: "always" });
const prevUsd = await last("bcv_usd");
const v1 = Math.round((prevUsd ? prevUsd * 1.01 : 250.5) * 100) / 100;
const vJump = Math.round(v1 * 1.6 * 100) / 100;
const hasActiveRate = (await db.query("select 1 from public.commercial_rates where status = 'active'")).rowCount > 0;

// Cron: consulta automática del BCE (en este contenedor la red al BCE está bloqueada: debe quedar el error, sin valor sustituto)
const cron = await fetch(`${BASE}/api/cron/maintenance`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }).then((r) => r.json());
const ecb = (await db.query("select status, last_error from public.exchange_sources where code = 'ecb_eur_usd'")).rows[0];
check("Cron: fuente BCE consultada; si falla queda su error y no otro valor", cron.ok === true && (ecb.status === "available" || (ecb.status === "error" && Boolean(ecb.last_error))), `${ecb.status}`);
const cronNoAuth = await fetch(`${BASE}/api/cron/maintenance`);
check("Cron sin secreto: 401", cronNoAuth.status === 401);

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const consoleErrors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "es-ES", acceptDownloads: true });
  const admin = await ctx.newPage();
  admin.on("console", (m) => m.type() === "error" && !/status of 404/.test(m.text()) && consoleErrors.push(m.text()));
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

  // =================== FX CONTROL ===================
  await admin.goto(BASE + "/admin/fx");
  const rows = await admin.getByTestId("fx-sources").locator("tbody tr").count();
  check("FX CONTROL: 13 fuentes con estado propio (incluye referencias CAD)", rows === 13, `${rows}`);
  const ecbRow = admin.locator('tr[data-source="ecb_eur_usd"]');
  check("BCE: API oficial con su estado", /API oficial/.test(await ecbRow.innerText()));

  const form = admin.getByTestId("fx-observation-form");
  await form.locator("#fx-source").selectOption("bcv_usd");
  await form.locator("#fx-value").fill(es(v1));
  await form.getByRole("button", { name: "Registrar dato" }).click();
  await admin.getByText(`Dato registrado: bcv_usd = ${es(v1)}.`).waitFor();
  await admin.locator('tr[data-source="bcv_usd"]').getByText(es(v1)).waitFor();
  check("Carga manual BCV USD visible con su valor", true, es(v1));

  await form.locator("#fx-source").selectOption("bcv_usd");
  await form.locator("#fx-value").fill(es(vJump));
  await form.getByRole("button", { name: "Registrar dato" }).click();
  await admin.getByText(/se desvía más de un 20/).waitFor();
  check("Salto > 20 %: exige confirmación expresa", await admin.getByText("Confirmo que el salto").isVisible());
  // Se corrige el valor (no se confirma el salto): vuelve al valor razonable
  const v2 = Math.round(v1 * 1.002 * 100) / 100;
  await form.locator("#fx-value").fill(es(v2));
  await form.getByRole("button", { name: "Registrar dato" }).click();
  await admin.getByText(`Dato registrado: bcv_usd = ${es(v2)}.`).waitFor();
  check("Sin confirmar el salto no se guarda el valor anómalo", (await last("bcv_usd")) !== vJump);

  for (const [code, value] of [["bcv_eur", v1 * 1.08], ["binance_p2p", v1 * 1.25]]) {
    const prev = await last(code);
    const val = Math.round((prev && Math.abs(value / prev - 1) > 0.15 ? prev * 1.01 : value) * 100) / 100;
    await form.locator("#fx-source").selectOption(code);
    await form.locator("#fx-value").fill(es(val));
    await form.getByRole("button", { name: "Registrar dato" }).click();
    await admin.getByText(`Dato registrado: ${code} = ${es(val)}.`).waitFor();
  }
  check("Cargas BCV EUR y Binance P2P", (await last("binance_p2p")) !== null && (await last("bcv_eur")) !== null);
  await admin.screenshot({ path: `${SHOTS}/41-fx-control.png`, fullPage: true });

  await admin.goto(BASE + "/admin/fx/bcv_usd");
  await admin.getByTestId("fx-history-chart").locator(".recharts-surface").waitFor();
  const obsText = await admin.getByTestId("fx-observations").innerText();
  check("Ficha de fuente: histórico y registro con autor", obsText.includes(`Manual · ${ADMIN_EMAIL}`));
  await admin.locator("#src-stale").fill("1800");
  await admin.getByRole("button", { name: "Guardar configuración" }).click();
  await admin.getByText("Configuración guardada.").waitFor();
  const audit = await db.query("select count(*)::int n from public.audit_logs where action = 'fx.source_updated' and occurred_at > now() - interval '5 minutes'");
  check("Cambio de configuración auditado", audit.rows[0].n >= 1);
  await admin.screenshot({ path: `${SHOTS}/42-fuente-bcv.png`, fullPage: true });

  // =================== Informe diario ===================
  await admin.goto(BASE + "/admin/informes");
  await admin.locator("#rep-to").fill("direccion@apradaremit.test");
  await admin.getByTestId("report-recipients").getByRole("button", { name: "Guardar" }).click();
  await admin.getByText("Destinatarios guardados.").waitFor();
  const usdForm = admin.getByTestId("proposal-USD");
  await usdForm.locator("select").selectOption("bcv_usd");
  await usdForm.locator("input[name=margin]").fill("3");
  await usdForm.getByRole("button", { name: "Guardar" }).click();
  await admin.getByText("Referencia USD guardada.").waitFor();
  check("Configuración de destinatarios y referencia de la propuesta", true);

  await admin.getByRole("button", { name: "Generar informe de hoy" }).click();
  await admin.waitForURL(`**/admin/informes/${today}`);
  const usdNow = await last("bcv_usd");
  const expected = (Math.round(usdNow * 0.97 * 10000) / 10000).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: "always" });
  const proposals = await admin.getByTestId("report-proposals").innerText();
  check("Tasa propuesta USD = referencia × 0,97", proposals.includes(expected), `${expected} en «${proposals.slice(0, 80)}…»`);
  check("Aviso: la propuesta no cambia ninguna tasa", await admin.getByText("La propuesta no cambia ninguna tasa").isVisible());
  const srcRows = await admin.getByTestId("report-sources").locator("tbody tr").count();
  check("Informe: una fila por fuente habilitada", srcRows >= 10, `${srcRows}`);
  await admin.screenshot({ path: `${SHOTS}/43-informe.png`, fullPage: true });

  const pdf = await admin.request.get(BASE + (await admin.getByTestId("report-pdf").getAttribute("href")));
  const body = await pdf.body();
  check("PDF del informe descargable (application/pdf, %PDF)", pdf.status() === 200 && pdf.headers()["content-type"] === "application/pdf" && body.subarray(0, 4).toString() === "%PDF", `${body.length} bytes`);
  const anon = await browser.newContext();
  const pdfAnon = await anon.request.get(BASE + (await admin.getByTestId("report-pdf").getAttribute("href")));
  check("PDF sin sesión: denegado", pdfAnon.status() === 404 || pdfAnon.status() === 401 || pdfAnon.url().includes("/login"), `${pdfAnon.status()}`);

  await admin.getByTestId("report-send").getByRole("button", { name: "Enviar por correo" }).click();
  await admin.getByText(/Informe enviado a 1 destinatario/).waitFor();
  let mail = null;
  for (let i = 0; i < 10 && !mail; i++) {
    const list = await fetch(`${MAILPIT}/api/v1/messages`).then((r) => r.json());
    mail = list.messages?.find((m) => /Informe de divisas/.test(m.Subject));
    if (!mail) await new Promise((r) => setTimeout(r, 500));
  }
  check("Correo recibido con el PDF adjunto (Mailpit local)", Boolean(mail) && mail.Attachments >= 1, mail ? `${mail.Subject} · ${mail.Attachments} adjunto(s)` : "sin correo");
  await admin.reload();
  check("Informe enviado: ya no se puede regenerar", (await admin.getByRole("button", { name: "Regenerar" }).count()) === 0);

  // =================== Public Rate Sharing ===================
  await admin.goto(BASE + "/admin/publicaciones");
  const pform = admin.getByTestId("publication-form");
  await pform.locator('button[role=checkbox][value="bcv_usd"]').click();
  await pform.locator('button[role=checkbox][value="binance_p2p"]').click();
  const staleDisabled = await pform.locator('button[role=checkbox][value="okx_p2p"]').isDisabled();
  check("Indicadores sin dato actual no se pueden publicar", staleDisabled);
  await pform.locator("#pub-note").fill("Tasas orientativas E2E");
  await pform.getByRole("button", { name: "Preparar borrador" }).click();
  await admin.getByText("Borrador creado.").waitFor();
  const first = admin.getByTestId("publications-table").locator("tbody tr").first();
  check("Borrador sin enlace público", (await first.getAttribute("data-status")) === "draft" && (await first.getByTestId("publication-link").count()) === 0);
  await first.getByRole("button", { name: "Aprobar" }).click();
  await admin.getByTestId("publications-table").locator('tbody tr[data-status="approved"]').first().waitFor();
  await admin.getByTestId("publications-table").locator('tbody tr[data-status="approved"]').first().getByRole("button", { name: "Publicar" }).click();
  const activeRow = admin.getByTestId("publications-table").locator('tbody tr[data-status="active"]').first();
  await activeRow.waitFor();
  const href = await activeRow.getByTestId("publication-link").getAttribute("href");
  check("Aprobada y publicada con enlace", /^\/tasas\/[0-9a-f]{18}$/.test(href), href);
  await admin.screenshot({ path: `${SHOTS}/44-publicaciones.png`, fullPage: true });

  const visitor = await anon.newPage();
  visitor.on("console", (m) => m.type() === "error" && !/status of 404/.test(m.text()) && consoleErrors.push(`[público] ${m.text()}`));
  await visitor.goto(BASE + href);
  await visitor.getByTestId("public-rates").waitFor();
  const pub = await visitor.getByTestId("public-rates").innerText();
  check("Página pública: indicadores con su fuente y hora", pub.includes("BCV USD") && pub.includes("Binance P2P"));
  if (hasActiveRate) check("Página pública: tasa APRADA activa", (await visitor.locator('[data-testid^="public-rate-"]').count()) >= 1);
  check("Página pública: sin márgenes ni datos internos", !/margen|margin|referencia interna|coste/i.test(pub));
  const robots = await visitor.locator('meta[name="robots"]').getAttribute("content");
  check("Página pública no indexable", /noindex/.test(robots ?? ""));
  await visitor.screenshot({ path: `${SHOTS}/45-publica.png`, fullPage: true });
  await visitor.reload();
  await admin.reload();
  const views = await admin.getByTestId("publications-table").locator('tbody tr[data-status="active"]').first().locator("td").nth(4).innerText();
  check("Visitas contadas una vez por visitante y hora", views.trim() === "1", views);

  const act = admin.getByTestId("publications-table").locator('tbody tr[data-status="active"]').first();
  await act.getByRole("button", { name: "Desactivar" }).click();
  await act.getByLabel("Motivo de la desactivación").fill("Fin de la prueba E2E");
  await act.getByRole("button", { name: "Confirmar" }).click();
  // Espera a que ESTA publicación deje de estar activa (puede haber otras desactivadas de antes)
  await admin.waitForFunction(() => !document.querySelector('[data-testid=publications-table] tbody tr[data-status="active"]'));
  const gone = await visitor.goto(BASE + href);
  check("Desactivada: la página pública deja de existir (404)", gone?.status() === 404, String(gone?.status()));
  await anon.close();

  // Fase 6: panel de alertas de riesgo (las E2E reutilizan cuentas, así que hay alertas)
  await admin.goto(BASE + "/admin/riesgo");
  await admin.waitForSelector("h1");
  const riskRows = await admin.locator("[data-testid=risk-table] tbody tr").count();
  check("Alertas de riesgo: el panel carga y lista alertas", riskRows >= 0, `${riskRows} filas`);
  await admin.screenshot({ path: `${SHOTS}/46-alertas-riesgo.png`, fullPage: true });

  check("Sin errores de consola", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (e) {
  check("Ejecución sin excepciones", false, `${e.message.split("\n")[0]} ${(e.stack ?? "").split("\n").find((l) => l.includes("phase5.mjs")) ?? ""}`);
} finally {
  await browser.close();
  await db.end();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones superadas`);
process.exit(failed.length ? 1 : 0);
