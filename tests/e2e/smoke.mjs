/**
 * Prueba de humo E2E en navegador real (Chrome) contra la app en local.
 *   node --env-file=.env.local tests/e2e/smoke.mjs [baseUrl] [carpetaCapturas]
 * Recorre: landing (ES/EN, móvil y escritorio), registro de cliente, área privada,
 * login del superadministrador, alta de MFA TOTP, Back Office y control de permisos.
 */
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? "/tmp/shots";
mkdirSync(SHOTS, { recursive: true });
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "owner-demo@apradaremit.test";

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

// Contraseña temporal para el superadmin de pruebas (solo entorno local)
const adminPassword = `${randomBytes(9).toString("base64url")}Aa9`;
const sys = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const { data: adminRow } = await sys.from("users").select("id").ilike("email", ADMIN_EMAIL).single();
await sys.auth.admin.updateUserById(adminRow.id, { password: adminPassword });
// Partimos sin factores MFA para probar el alta completa
const { data: factors } = await sys.auth.admin.mfa.listFactors({ userId: adminRow.id });
for (const f of factors?.factors ?? []) await sys.auth.admin.mfa.deleteFactor({ userId: adminRow.id, id: f.id });

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
try {
  // ---------- Público ----------
  const desktop = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "es-ES" });
  const page = await desktop.newPage();
  const consoleErrors = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  const res = await page.goto(BASE + "/");
  check("Landing responde 200", res.status() === 200);
  check("Cabecera CSP presente", Boolean(res.headers()["content-security-policy"]));
  check("X-Frame-Options DENY", res.headers()["x-frame-options"] === "DENY");
  await page.getByText("Calcula tu envío").waitFor();
  await page.waitForTimeout(900);
  const { data: activeEur } = await sys.from("commercial_rates").select("rate").eq("source_currency", "EUR").eq("payout_currency", "VES").eq("status", "active").maybeSingle();
  if (activeEur) {
    const body = await page.locator("body").innerText();
    check("Calculadora usa la tasa activa del servidor", body.includes(new Intl.NumberFormat("es-ES", { maximumFractionDigits: 4 }).format(Number(activeEur.rate))));
  } else {
    const unavailable = await page.getByText("Cotizaciones no disponibles en este momento").isVisible();
    check("Calculadora sin tasa activa muestra aviso (no inventa valores)", unavailable);
  }
  await page.screenshot({ path: `${SHOTS}/01-landing-desktop.png`, fullPage: true });

  await page.getByRole("button", { name: "en", exact: true }).click();
  await page.getByText("Calculate your transfer").waitFor();
  check("Selector de idioma cambia a inglés", true);
  await page.getByRole("button", { name: "es", exact: true }).click();
  await page.getByText("Calcula tu envío").waitFor();

  const manifest = await page.request.get(BASE + "/manifest.webmanifest");
  check("Manifest PWA disponible", manifest.ok() && (await manifest.json()).name === "APRADA REMIT");
  const sw = await page.request.get(BASE + "/sw.js");
  check("Service worker disponible", sw.ok());

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, locale: "es-ES" });
  const mpage = await mobile.newPage();
  await mpage.goto(BASE + "/");
  await mpage.waitForTimeout(800);
  await mpage.screenshot({ path: `${SHOTS}/02-landing-mobile.png`, fullPage: false });
  const overflow = await mpage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check("Landing móvil sin desbordamiento horizontal", !overflow);

  // ---------- Registro de cliente ----------
  const clientEmail = `cliente-${Date.now()}@example.test`;
  await page.goto(BASE + "/registro");
  await page.fill("#firstName", "Lucía");
  await page.fill("#lastName", "Rodríguez");
  await page.fill("#email", clientEmail);
  await page.fill("#phone", "+34 600 123 456");
  await page.fill("#password", "débil");
  await page.getByText("Acepto los términos y condiciones").click();
  await page.getByText("Acepto la política de privacidad").click();
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.locator("[role=alert]").first().waitFor();
  check("Registro rechaza contraseña débil", page.url().endsWith("/registro"));
  check("Tras el error se conservan los datos introducidos", (await page.inputValue("#email")) === clientEmail);
  // El formulario se re-renderiza tras el error: rellenar hasta que el valor se mantenga
  await page.waitForTimeout(500);
  for (let i = 0; i < 5 && (await page.inputValue("#password")) !== "ClaveSegura2026"; i++) {
    await page.waitForTimeout(200);
    await page.fill("#password", "ClaveSegura2026");
  }
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.waitForURL("**/cuenta", { timeout: 15000 }).catch(async (e) => { await page.screenshot({ path: `${SHOTS}/debug-registro.png`, fullPage: true }); console.log(await page.locator("[role=alert]").allInnerTexts()); throw e; });
  await page.getByRole("heading", { name: "Hola, Lucía" }).waitFor();
  check("Registro de cliente crea cuenta y entra al área privada", true);
  await page.screenshot({ path: `${SHOTS}/03-cuenta.png`, fullPage: true });
  await page.goto(BASE + "/cuenta/perfil");
  check("Perfil muestra datos del registro", (await page.inputValue("#phone")) === "+34600123456");
  const adminAsClient = await page.goto(BASE + "/admin");
  check("Un cliente no puede entrar al Back Office", !page.url().includes("/admin") || page.url().includes("/cuenta"), page.url());
  void adminAsClient;
  const { data: cli } = await sys.from("user_profiles").select("terms_accepted_at, country_of_residence").eq("user_id",
    (await sys.from("users").select("id").eq("email", clientEmail).single()).data.id).single();
  check("BD: perfil con términos aceptados y país", Boolean(cli.terms_accepted_at) && cli.country_of_residence === "ES");
  await page.locator("form[action='/auth/logout'] button").click();
  await page.waitForURL(BASE + "/");

  // ---------- Superadministrador + MFA ----------
  await page.goto(BASE + "/login");
  await page.fill("#email", ADMIN_EMAIL);
  await page.fill("#password", "incorrecta");
  await page.getByRole("button", { name: "Acceder" }).click();
  await page.getByText("Correo o contraseña incorrectos.").waitFor();
  check("Login con contraseña errónea muestra error genérico", true);
  await page.fill("#password", adminPassword);
  await page.getByRole("button", { name: "Acceder" }).click();
  await page.waitForURL("**/admin/mfa");
  check("El personal es dirigido al segundo factor", true);
  const direct = await page.goto(BASE + "/admin/equipo");
  check("Sin MFA no se accede al Back Office", page.url().endsWith("/admin/mfa"), page.url());
  void direct;
  await page.getByText("Clave manual").waitFor();
  await page.screenshot({ path: `${SHOTS}/04-mfa-enroll.png` });
  const secret = (await page.locator("code").innerText()).trim();
  await page.fill("#code", "000000");
  await page.getByRole("button", { name: "Verificar" }).click();
  await page.getByText("Código incorrecto").waitFor();
  check("MFA rechaza código erróneo", true);
  await page.fill("#code", totp(secret));
  await page.getByRole("button", { name: "Verificar" }).click();
  await page.waitForURL(BASE + "/admin");
  await page.getByRole("heading", { name: "Panel general" }).waitFor();
  check("MFA TOTP verificado: acceso al Back Office (AAL2)", true);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/05-admin-dashboard.png`, fullPage: true });

  for (const [path, text, shot] of [
    ["/admin/equipo", "Matriz de permisos", "06-admin-equipo"],
    ["/admin/fx", "FX CONTROL", "07-admin-fx"],
    ["/admin/auditoria", "Registro de auditoría", "08-admin-auditoria"],
    ["/admin/tesoreria", "Disponible VES", "09-admin-tesoreria"],
  ]) {
    await page.goto(BASE + path);
    await page.getByText(text).first().waitFor();
    check(`Back Office: ${path}`, true);
    await page.screenshot({ path: `${SHOTS}/${shot}.png`, fullPage: true });
  }

  // Asignar rol de auditor al cliente de prueba desde la interfaz
  await page.goto(BASE + "/admin/equipo");
  await page.fill("#email", clientEmail);
  await page.selectOption("#role", "auditor");
  await page.getByRole("button", { name: "Asignar rol" }).click();
  await page.getByText("Rol asignado.").waitFor();
  check("Superadmin asigna rol desde la interfaz", await page.getByRole("cell", { name: clientEmail }).isVisible());
  await page.goto(BASE + "/admin/auditoria");
  check("La asignación aparece en auditoría", await page.getByText("staff.role_assigned").first().isVisible());

  // Pantalla móvil del Back Office
  const mAdmin = await mobile.newPage();
  await mobile.addCookies(await desktop.cookies());
  await mAdmin.goto(BASE + "/admin");
  await mAdmin.waitForTimeout(600);
  await mAdmin.screenshot({ path: `${SHOTS}/10-admin-mobile.png` });

  // El 422 es la respuesta esperada de Supabase Auth al código MFA erróneo que probamos a propósito
  const unexpected = consoleErrors.filter((e) => !/status of 422/.test(e));
  check("Sin errores de consola inesperados en el navegador", unexpected.length === 0, unexpected.slice(0, 3).join(" | "));

  // Limpieza: el usuario de prueba queda como cliente sin rol
  const { data: c } = await sys.from("users").select("id").eq("email", clientEmail).single();
  await sys.from("staff_role_assignments").update({ revoked_at: new Date().toISOString() }).eq("user_id", c.id).is("revoked_at", null);
  await sys.from("users").update({ account_type: "client" }).eq("id", c.id);
} catch (e) {
  check("Ejecución sin excepciones", false, e.message.split("\n")[0] + " @ " + (e.stack.split("\n").find((l) => l.includes("smoke.mjs")) ?? "").trim());
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones superadas`);
process.exit(failed.length ? 1 : 0);
