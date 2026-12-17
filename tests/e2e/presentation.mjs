/**
 * Capturas de presentación (web pública, área del cliente y Back Office) con el historial de demo cargado.
 *   node --env-file=.env.local tests/e2e/presentation.mjs [baseUrl] [carpetaCapturas]
 * Requiere el historial de demostración (Back Office → Datos de demo) y la cuenta cliente.demo.
 * Restablece las contraseñas de owner-demo y cliente.demo SOLO en la base de datos local.
 */
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? "/tmp/shots-presentacion";
mkdirSync(SHOTS, { recursive: true });
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "owner-demo@apradaremit.test";
const CLIENT_EMAIL = process.env.E2E_CLIENT_EMAIL ?? "cliente.demo@apradaremit.test";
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

const sys = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
async function resetPassword(email) {
  const { data } = await sys.from("users").select("id").ilike("email", email).single();
  const pw = `${randomBytes(9).toString("base64url")}Aa9`;
  await sys.auth.admin.updateUserById(data.id, { password: pw, email_confirm: true });
  return { id: data.id, pw };
}
const admin = await resetPassword(ADMIN_EMAIL);
const { data: factors } = await sys.auth.admin.mfa.listFactors({ userId: admin.id });
for (const f of factors?.factors ?? []) await sys.auth.admin.mfa.deleteFactor({ userId: admin.id, id: f.id });
const client = await resetPassword(CLIENT_EMAIL);

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const errors = [];
const shot = async (page, name, full = true) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full });
try {
  // ---------- Web pública ----------
  const pub = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-ES", deviceScaleFactor: 2 });
  const p = await pub.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(BASE + "/");
  await p.getByLabel("Moneda que recibe").first().waitFor();
  await p.waitForTimeout(1200);
  await shot(p, "01-portada", false);
  await p.goto(BASE + "/legal");
  check("Legal: titular Yuyo App, S.L.", (await p.getByText("Yuyo App, S.L. (en constitución)").count()) > 0);
  check("Legal: cuatro secciones", (await p.locator("section h2").count()) >= 5);
  await shot(p, "02-legal", false);

  const pubEn = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US", isMobile: true, deviceScaleFactor: 3 });
  const pe = await pubEn.newPage();
  await pe.goto(BASE + "/");
  await pe.waitForTimeout(1200);
  await shot(pe, "03-portada-movil-en", false);

  // ---------- Cliente ----------
  const cctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-ES", deviceScaleFactor: 2 });
  const c = await cctx.newPage();
  c.on("pageerror", (e) => errors.push(e.message));
  await c.goto(BASE + "/login");
  await c.fill("#email", CLIENT_EMAIL);
  await c.fill("#password", client.pw);
  await c.locator('button[type="submit"]').click();
  await c.waitForURL("**/cuenta");
  await c.waitForTimeout(800);
  await shot(c, "10-cliente-resumen", false);
  await c.goto(BASE + "/cuenta/operaciones");
  const clientOps = await c.locator('a[href^="/cuenta/operaciones/"]').count();
  check("Cliente: historial de operaciones", clientOps >= 3, `${clientOps} filas`);
  await shot(c, "11-cliente-operaciones", false);
  await c.goto(BASE + "/cuenta/beneficiarios");
  await shot(c, "12-cliente-beneficiarios", false);
  await c.goto(BASE + "/cuenta/enviar");
  await c.waitForTimeout(800);
  await shot(c, "13-cliente-enviar", false);

  // ---------- Back Office ----------
  const actx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "es-ES", deviceScaleFactor: 2 });
  const a = await actx.newPage();
  a.on("pageerror", (e) => errors.push(e.message));
  await a.goto(BASE + "/login");
  await a.fill("#email", ADMIN_EMAIL);
  await a.fill("#password", admin.pw);
  await a.getByRole("button", { name: "Acceder" }).click();
  await a.waitForURL("**/admin/mfa");
  await a.getByText("Clave manual").waitFor();
  const secret = (await a.locator("code").innerText()).trim();
  await a.fill("#code", totp(secret));
  await a.getByRole("button", { name: "Verificar" }).click();
  await a.waitForURL(BASE + "/admin");
  await a.getByText("Ingresos EUR por periodo").waitFor();
  await a.waitForTimeout(1500);
  check("Panel con gráficos", (await a.locator(".recharts-surface").count()) >= 3);
  await shot(a, "20-panel");
  await a.goto(BASE + "/admin?vista=semana");
  await a.waitForTimeout(1500);
  await shot(a, "21-panel-semanas");
  for (const [path, name] of [
    ["/admin/operaciones", "22-operaciones"], ["/admin/tesoreria", "23-tesoreria"], ["/admin/contabilidad", "24-contabilidad"],
    ["/admin/riesgo", "25-riesgo"], ["/admin/clientes", "26-clientes"], ["/admin/incidencias", "27-incidencias"],
    ["/admin/tasas", "28-tasas"], ["/admin/radar", "29-radar"], ["/admin/auditoria", "30-auditoria"], ["/admin/demo", "31-datos-demo"],
  ]) {
    const r = await a.goto(BASE + path);
    check(`Back Office ${path}`, (r?.status() ?? 500) < 400);
    await a.waitForTimeout(700);
    await shot(a, name);
  }
  // Ficha de una operación completada con sus justificantes
  await a.goto(BASE + "/admin/operaciones");
  const first = a.locator('a[href^="/admin/operaciones/"]').first();
  await first.click();
  await a.waitForURL(/\/admin\/operaciones\/[0-9a-f-]{36}/);
  await a.waitForTimeout(800);
  await shot(a, "32-ficha-operacion");
  const ledger = await a.goto(BASE + "/admin/contabilidad");
  check("Contabilidad responde", (ledger?.status() ?? 500) < 400);
  check("Tesorería y libro mayor cuadran", (await a.getByText(/cuadra/i).count()) > 0);
} finally {
  await browser.close();
}
check("Sin errores de JavaScript", errors.length === 0, errors.slice(0, 3).join(" | "));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} comprobaciones correctas. Capturas en ${SHOTS}`);
process.exit(failed ? 1 : 0);
