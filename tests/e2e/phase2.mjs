/**
 * E2E de la Fase 2 en navegador real (Chrome) contra la app en local.
 *   node --env-file=.env.local tests/e2e/phase2.mjs [baseUrl] [carpetaCapturas]
 * Recorre: tasas APRADA y comisiones (Back Office con MFA), calculadora pública con tasa
 * activa, perfil, verificación de identidad con subida de documentos, beneficiarios con
 * cambio de cuenta versionado, cotización con cuenta atrás, caducidad y renovación,
 * revisión KYC por el personal y recuperación de contraseña por email (Mailpit local).
 */
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import pg from "pg";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv[2] ?? "http://localhost:3000";
const SHOTS = process.argv[3] ?? "/tmp/shots2";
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

const sys = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const db = new pg.Client({ connectionString: DB_URL });
await db.connect();

// Superadmin de pruebas: contraseña temporal y sin factores (alta de MFA completa)
const adminPassword = `${randomBytes(9).toString("base64url")}Aa9`;
const { data: adminRow } = await sys.from("users").select("id").ilike("email", ADMIN_EMAIL).single();
await sys.auth.admin.updateUserById(adminRow.id, { password: adminPassword });
const { data: factors } = await sys.auth.admin.mfa.listFactors({ userId: adminRow.id });
for (const f of factors?.factors ?? []) await sys.auth.admin.mfa.deleteFactor({ userId: adminRow.id, id: f.id });

const png = await sharp({ create: { width: 240, height: 150, channels: 3, background: "#1e3a5f" } }).png().toBuffer();
const jpg = await sharp({ create: { width: 240, height: 150, channels: 3, background: "#c8a24a" } }).jpeg().toBuffer();

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
const consoleErrors = [];
try {
  // =================== Back Office: tasas y comisiones ===================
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
  check("Superadmin con MFA (AAL2)", true);

  await admin.goto(BASE + "/admin/tasas");
  await admin.getByRole("heading", { name: "Tasas comerciales APRADA" }).waitFor();
  const hadActiveEur = (await sys.from("commercial_rates").select("id").eq("source_currency", "EUR").eq("payout_currency", "VES").eq("status", "active")).data?.length > 0;

  // Comisión EUR
  const feeName = `E2E EUR ${Date.now()}`;
  await admin.fill("#fee-name", feeName);
  await admin.selectOption("#fee-currency", "EUR");
  await admin.fill("#fee-fixed", "1.50");
  await admin.fill("#fee-percent", "1");
  await admin.fill("#fee-min", "2.50");
  await admin.fill("#fee-max", "40");
  await admin.fill("#fee-minsend", "20");
  await admin.fill("#fee-maxsend", "3000");
  await admin.getByRole("button", { name: "Crear comisión" }).click();
  await admin.getByText("Comisión creada.").waitFor();
  check("Back Office: crear comisión EUR", true);

  // Tasa EUR por referencia − margen (la página se ha revalidado: la nueva comisión aparece)
  await admin.goto(BASE + "/admin/tasas");
  await admin.selectOption("#rate-currency", "EUR");
  await admin.selectOption("#rate-mode", "margin");
  await admin.selectOption("#rate-source", "bcv_eur");
  await admin.fill("#rate-ref", "60");
  await admin.fill("#rate-margin", "3");
  const feeOption = admin.locator("#rate-fee option", { hasText: feeName });
  await admin.selectOption("#rate-fee", await feeOption.getAttribute("value"));
  await admin.getByTestId("rate-scenarios").getByText("58,2").first().waitFor();
  const scen = await admin.getByTestId("rate-scenarios").innerText();
  check("Escenarios 100/500/1000 calculados antes de guardar", /5\.?674,50/.test(scen) && /28\.?721,70/.test(scen) && /57\.?530,70/.test(scen), scen.replace(/\s+/g, " "));
  await admin.getByRole("button", { name: "Crear tasa en borrador" }).click();
  await admin.getByText("Tasa creada en borrador.").waitFor();
  const { data: draft } = await sys.from("commercial_rates").select("id, rate, margin_percent, status").eq("source_currency", "EUR").eq("payout_currency", "VES").order("created_at", { ascending: false }).limit(1).single();
  check("BD: tasa en borrador = 60 × (1 − 3 %) = 58,2", draft.status === "draft" && Number(draft.rate) === 58.2, `${draft.rate}`);

  await admin.goto(BASE + "/admin/tasas");
  const draftRow = admin.locator(`tr[data-rate-id="${draft.id}"]`);
  await draftRow.getByRole("button", { name: "Activar" }).click();
  await admin.getByText(hadActiveEur ? /Tasa activada|desviación/ : "Tasa activada.").first().waitFor();
  if (await admin.getByText("Confirmo la desviación").isVisible().catch(() => false)) {
    await admin.getByText("Confirmo la desviación").click();
    await draftRow.getByRole("button", { name: "Activar" }).click();
    await admin.getByText("Tasa activada.").waitFor();
  }
  const { data: activeEur } = await sys.from("commercial_rates").select("id, status, activated_by").eq("id", draft.id).single();
  check("Activación manual con autor registrado", activeEur.status === "active" && activeEur.activated_by === adminRow.id);
  await admin.goto(BASE + "/admin/tasas");
  check("Tarjeta de tasa activa EUR visible", await admin.getByTestId("active-rate-EUR").getByText("58,2").isVisible());
  await admin.screenshot({ path: `${SHOTS}/11-admin-tasas.png`, fullPage: true });

  // USD: comisión + tasa manual programada y luego descartada
  await admin.fill("#fee-name", `E2E USD ${Date.now()}`);
  await admin.selectOption("#fee-currency", "USD");
  await admin.getByRole("button", { name: "Crear comisión" }).click();
  await admin.getByText("Comisión creada.").waitFor();
  await admin.goto(BASE + "/admin/tasas");
  await admin.selectOption("#rate-currency", "USD");
  await admin.selectOption("#rate-mode", "manual");
  await admin.fill("#rate-rate", "52.75");
  await admin.getByRole("button", { name: "Crear tasa en borrador" }).click();
  await admin.getByText("Tasa creada en borrador.").waitFor();
  const { data: usdDraft } = await sys.from("commercial_rates").select("id").eq("source_currency", "USD").eq("payout_currency", "VES").eq("status", "draft").order("created_at", { ascending: false }).limit(1).single();
  await admin.goto(BASE + "/admin/tasas");
  const usdRow = admin.locator(`tr[data-rate-id="${usdDraft.id}"]`);
  await usdRow.getByRole("button", { name: "Programar" }).click();
  await usdRow.locator("input[name=at]").waitFor();
  await usdRow.getByRole("button", { name: "Programar" }).click();
  await admin.getByText("Tasa programada.").waitFor();
  const { data: sched } = await sys.from("commercial_rates").select("id, status, scheduled_for, scheduled_by").eq("id", usdDraft.id).single();
  const mins = (new Date(sched.scheduled_for).getTime() - Date.now()) / 60000;
  check("Tasa USD programada (+1 h, hora de Madrid) sin activarse", sched.status === "scheduled" && mins > 55 && mins < 65 && sched.scheduled_by === adminRow.id, `${mins.toFixed(1)} min`);
  await admin.goto(BASE + "/admin/tasas");
  const schedRow = admin.locator(`tr[data-rate-id="${usdDraft.id}"]`);
  await schedRow.getByRole("button", { name: "Descartar" }).click();
  await schedRow.getByLabel("Motivo").fill("Prueba E2E");
  await schedRow.getByRole("button", { name: "Desactivar" }).click();
  await schedRow.getByText("Prueba E2E").waitFor();
  check("Tasa programada descartada con motivo", (await sys.from("commercial_rates").select("status").eq("id", sched.id).single()).data.status === "inactive");

  // =================== Calculadora pública con tasa activa ===================
  const clientCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
  const page = await clientCtx.newPage();
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(`[cliente] ${m.text()}`));
  await page.goto(BASE + "/");
  await page.getByText("Calcula tu envío").waitFor();
  await page.waitForTimeout(1200);
  const landingText = await page.locator("body").innerText();
  check("Calculadora pública usa la tasa activa del servidor", /58,2/.test(landingText));

  // =================== Registro y perfil ===================
  const clientEmail = `cliente-f2-${Date.now()}@example.test`;
  const clientPassword = "ClaveSegura2026";
  await page.goto(BASE + "/registro");
  await page.fill("#firstName", "Carlos");
  await page.fill("#lastName", "Mendoza");
  await page.fill("#email", clientEmail);
  await page.fill("#phone", "+34 611 222 333");
  await page.fill("#password", clientPassword);
  await page.getByText("Acepto los términos y condiciones").click();
  await page.getByText("Acepto la política de privacidad").click();
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await page.waitForURL("**/cuenta", { timeout: 15000 });
  const { data: clientRow } = await sys.from("users").select("id").eq("email", clientEmail).single();
  check("Registro de cliente", Boolean(clientRow?.id));

  await page.goto(BASE + "/cuenta/verificacion");
  check("Verificación exige perfil completo", await page.getByText("Primero completa tu perfil").isVisible());

  await page.goto(BASE + "/cuenta/perfil");
  await page.fill("#addressLine1", "Calle Gran Vía 1");
  await page.fill("#city", "Madrid");
  await page.fill("#postalCode", "28013");
  await page.getByRole("button", { name: "Guardar perfil" }).click();
  await page.getByText("Perfil actualizado.").waitFor();
  check("Perfil: dirección guardada", true);
  await page.selectOption("#documentType", "passport");
  await page.selectOption("#documentCountry", "VE");
  await page.fill("#documentNumber", "123");
  await page.fill("#dateOfBirth", "1988-05-20");
  await page.getByRole("button", { name: "Guardar identidad" }).click();
  await page.getByText("Número de documento no válido").waitFor();
  check("Perfil: documento con formato erróneo rechazado", true);
  const docNumber = `P${Date.now().toString().slice(-8)}`;
  await page.fill("#documentNumber", docNumber);
  await page.getByRole("button", { name: "Guardar identidad" }).click();
  await page.getByText("Datos de identidad guardados.").waitFor();
  const { rows: profRows } = await db.query("select document_number_enc, document_last4 from public.user_profiles where user_id = $1", [clientRow.id]);
  check("BD: documento cifrado (no en claro) y últimos 4", profRows[0].document_number_enc.startsWith("v1.") && !profRows[0].document_number_enc.includes(docNumber) && profRows[0].document_last4 === docNumber.slice(-4));
  await page.screenshot({ path: `${SHOTS}/12-cuenta-perfil.png`, fullPage: true });

  // =================== Verificación de identidad ===================
  const fake = await page.request.post(BASE + "/api/kyc/upload", {
    multipart: { kind: "selfie", file: { name: "foto.png", mimeType: "image/png", buffer: Buffer.from("<svg onload=alert(1)>") } },
  });
  check("Subida: fichero disfrazado (SVG como PNG) rechazado por firma", fake.status() === 415, String(fake.status()));
  const anon = await (await browser.newContext()).request.post(BASE + "/api/kyc/upload", { multipart: { kind: "selfie", file: { name: "a.png", mimeType: "image/png", buffer: png } } });
  check("Subida sin sesión rechazada", anon.status() === 401, String(anon.status()));

  await page.goto(BASE + "/cuenta/verificacion");
  await page.setInputFiles("#file-document_front", { name: "pasaporte.png", mimeType: "image/png", buffer: png });
  await page.setInputFiles("#file-selfie", { name: "selfie.jpg", mimeType: "image/jpeg", buffer: jpg });
  await page.getByText("Subido").nth(1).waitFor();
  await page.screenshot({ path: `${SHOTS}/13-cuenta-verificacion.png`, fullPage: true });
  await page.getByRole("button", { name: "Enviar para revisión" }).click();
  await page.getByText("Documentación en revisión").waitFor();
  const { data: kycRow } = await sys.from("users").select("kyc_status").eq("id", clientRow.id).single();
  check("Verificación enviada: estado pendiente", kycRow.kyc_status === "pending");
  const { data: objs } = await sys.storage.from("kyc-documents").list(`${clientRow.id}/kyc`);
  check("Documentos en bucket privado bajo la carpeta del cliente", (objs ?? []).length >= 2, `${objs?.length}`);
  const publicTry = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/kyc-documents/${clientRow.id}/kyc/${objs[0].name}`);
  check("Documento KYC no accesible públicamente", publicTry.status >= 400, String(publicTry.status));

  // =================== Beneficiarios ===================
  await page.goto(BASE + "/cuenta/beneficiarios/nuevo");
  await page.fill("#firstName", "María");
  await page.fill("#lastName", "Mendoza");
  await page.fill("#documentNumber", "12345678");
  await page.fill("#alias", "Mamá");
  await page.selectOption("#bankCode", "0134");
  await page.fill("#accountNumber", "01020000111122223333");
  await page.getByText("He revisado los datos").click();
  await page.getByRole("button", { name: "Guardar beneficiario" }).click();
  await page.getByText("La cuenta debe tener 20 dígitos y empezar por el código del banco.").waitFor();
  check("Beneficiario: cuenta que no corresponde al banco rechazada", true);
  await page.fill("#accountNumber", "0134 0000 11 2222333344");
  await page.getByText("He revisado los datos").click();
  await page.getByRole("button", { name: "Guardar beneficiario" }).click();
  await page.waitForURL(/\/cuenta\/beneficiarios\/[0-9a-f-]{36}$/);
  const benId = page.url().split("/").pop();
  check("Beneficiario creado", await page.getByRole("heading", { name: "María Mendoza" }).isVisible());
  const { rows: accRows } = await db.query("select account_number_enc, account_last4 from public.beneficiary_accounts where beneficiary_id = $1", [benId]);
  check("BD: número de cuenta cifrado", accRows[0].account_number_enc.startsWith("v1.") && accRows[0].account_last4 === "3344");

  await page.getByRole("button", { name: "Cambiar cuenta de cobro" }).click();
  await page.getByText("Pago Móvil", { exact: true }).click();
  await page.selectOption("#bankCode", "0102");
  await page.fill("#phone", "0414 555 1234");
  await page.getByRole("button", { name: "Confirmar cambio" }).click();
  await page.getByText("Debes confirmar expresamente el cambio.").waitFor();
  check("Cambio de cuenta exige confirmación expresa", true);
  await page.getByText("Confirmo el cambio").click();
  await page.getByRole("button", { name: "Confirmar cambio" }).click();
  await page.getByText("Cuenta actualizada.").waitFor();
  await page.reload();
  check("Historial de versiones: v2 actual, v1 conservada", (await page.getByText("v2").first().isVisible()) && (await page.getByRole("cell", { name: /^v1/ }).isVisible()));
  await page.screenshot({ path: `${SHOTS}/14-cuenta-beneficiario.png`, fullPage: true });

  // =================== Cotización ===================
  await page.goto(BASE + `/cuenta/enviar?beneficiario=${benId}`);
  await page.fill("#amount", "250");
  await page.getByText("Recibe en Venezuela").waitFor();
  await page.screenshot({ path: `${SHOTS}/15-cuenta-enviar.png`, fullPage: true });
  await page.getByRole("button", { name: "Obtener cotización garantizada" }).click();
  await page.waitForURL(/\/cuenta\/cotizaciones\/[0-9a-f-]{36}/);
  const quoteId = page.url().split("/").pop().split("?")[0];
  const countdown = await page.getByTestId("quote-countdown").innerText();
  check("Cuenta atrás de 10 minutos visible", /^(09:5\d|10:00)$/.test(countdown.trim()), countdown);
  const { rows: qRows } = await db.query(
    "select send_amount::text, fee_amount::text, receive_amount::text, rate_applied::text, extract(epoch from expires_at - created_at)::int secs from public.quotes where id = $1",
    [quoteId],
  );
  // comisión = max(1,50 + 250 × 1 %, 2,50) = 4,00 ; neto 246 ; recibe 246 × 58,2 = 14.317,20
  check("BD: cotización calculada en servidor y congelada 600 s", qRows[0].fee_amount === "4.00" && qRows[0].receive_amount === "14317.20" && qRows[0].secs === 600, JSON.stringify(qRows[0]));
  check("Cotización muestra importe y beneficiario", (await page.getByText("14.317,20").first().isVisible()) && (await page.getByText("María Mendoza").isVisible()));
  await page.screenshot({ path: `${SHOTS}/16-cuenta-cotizacion.png`, fullPage: true });

  // Caducidad (simulada en BD) y renovación
  await db.query("begin");
  await db.query("set local session_replication_role = replica");
  await db.query("update public.quotes set created_at = now() - interval '11 minutes', expires_at = now() - interval '1 minute' where id = $1", [quoteId]);
  await db.query("commit");
  await page.reload();
  await page.getByText("La cotización ha vencido").waitFor();
  check("Cotización vencida: no aceptable y ofrece renovar", await page.getByRole("button", { name: "Nueva cotización con la tasa actual" }).isVisible());
  await page.getByRole("button", { name: "Nueva cotización con la tasa actual" }).click();
  await page.waitForURL((u) => u.pathname.startsWith("/cuenta/cotizaciones/") && !u.pathname.endsWith(quoteId));
  check("Renovación crea una cotización nueva", await page.getByTestId("quote-countdown").isVisible());
  await page.getByRole("button", { name: "Descartar" }).click();
  await page.waitForURL("**/cuenta/enviar");
  const { count: issued } = await sys.from("quotes").select("id", { count: "exact", head: true }).eq("user_id", clientRow.id).eq("status", "issued").gt("expires_at", new Date().toISOString());
  const { count: cancelled } = await sys.from("quotes").select("id", { count: "exact", head: true }).eq("user_id", clientRow.id).eq("status", "cancelled");
  check("Cotización descartada (ninguna vigente)", issued === 0 && cancelled === 1);

  // =================== Revisión KYC en el Back Office ===================
  await admin.goto(BASE + "/admin/clientes?kyc=pending");
  await admin.locator(`a[href="/admin/clientes/${clientRow.id}"]`).click();
  await admin.getByText("Verificaciones de identidad").waitFor();
  const docHref = await admin.getByRole("link", { name: /Documento \(anverso\)/ }).getAttribute("href");
  const docRes = await admin.request.get(BASE + docHref);
  check("Personal con kyc.review + MFA ve el documento", docRes.ok() && docRes.headers()["content-type"] === "image/png" && docRes.headers()["cache-control"].includes("no-store"));
  const clientDoc = await page.request.get(BASE + docHref);
  check("El cliente no puede usar el visor de documentos del personal", clientDoc.status() === 403, String(clientDoc.status()));
  await admin.getByRole("button", { name: "Rechazar" }).click();
  await admin.getByText("Indica el motivo del rechazo.").waitFor();
  check("Rechazo exige motivo", true);
  await admin.screenshot({ path: `${SHOTS}/17-admin-cliente-kyc.png`, fullPage: true });
  await admin.getByRole("button", { name: "Aprobar" }).click();
  await admin.getByText("KYC: approved").waitFor();
  check("KYC aprobado por el personal", (await sys.from("users").select("kyc_status").eq("id", clientRow.id).single()).data.kyc_status === "approved");
  await page.goto(BASE + "/cuenta/verificacion");
  check("El cliente ve su identidad verificada", await page.getByText("Identidad verificada").isVisible());
  const { count: audits } = await sys.from("audit_logs").select("id", { count: "exact", head: true }).eq("action", "kyc.approve");
  check("Aprobación registrada en auditoría", (audits ?? 0) >= 1);

  await admin.goto(BASE + "/admin/beneficiarios");
  check("Back Office: beneficiario con cambio reciente señalado", await admin.getByText("1 cambio(s) · reciente").first().isVisible());
  await admin.screenshot({ path: `${SHOTS}/18-admin-beneficiarios.png`, fullPage: true });

  // =================== Recuperación de contraseña ===================
  await page.locator("form[action='/auth/logout'] button").click();
  await page.waitForURL(BASE + "/");
  await page.goto(BASE + "/login");
  await page.getByRole("link", { name: "¿Has olvidado tu contraseña?" }).click();
  await page.waitForURL("**/recuperar");
  await page.getByRole("heading", { name: "Recuperar contraseña" }).waitFor();
  await page.fill("#email", clientEmail);
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await page.getByText("Si el correo está registrado").waitFor();
  let link = null;
  for (let i = 0; i < 20 && !link; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${clientEmail}`)}`)).json();
    const msg = list.messages?.find((m) => /reset|password|contraseña/i.test(m.Subject));
    if (msg) {
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json();
      link = (full.Text.match(/https?:\/\/\S+verify\S+/) ?? [])[0]?.replace(/&amp;/g, "&") ?? null;
    }
  }
  check("Email de recuperación recibido (Mailpit)", Boolean(link));
  await page.goto(link);
  await page.waitForURL("**/restablecer");
  await page.fill("#password", "NuevaClave2027");
  await page.fill("#confirm", "NoCoincide2027");
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await page.getByText("Las contraseñas no coinciden.").waitFor();
  await page.fill("#password", "NuevaClave2027");
  await page.fill("#confirm", "NuevaClave2027");
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await page.waitForURL("**/login?reset=1");
  await page.fill("#email", clientEmail);
  await page.fill("#password", "NuevaClave2027");
  await page.getByRole("button", { name: "Acceder" }).click();
  await page.waitForURL("**/cuenta");
  check("Contraseña restablecida y acceso con la nueva", true);

  // Móvil: flujo de envío sin desbordamiento
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, locale: "es-ES" });
  await mobile.addCookies(await clientCtx.cookies());
  const m = await mobile.newPage();
  await m.goto(BASE + "/cuenta/enviar");
  await m.getByText("Recibe en Venezuela").waitFor();
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check("Enviar dinero en móvil sin desbordamiento", !overflow);
  await m.screenshot({ path: `${SHOTS}/19-movil-enviar.png`, fullPage: true });

  const unexpected = consoleErrors.filter((e) => !/status of 4(04|15|22)/.test(e));
  check("Sin errores de consola inesperados", unexpected.length === 0, unexpected.slice(0, 3).join(" | "));
} catch (e) {
  check("Ejecución sin excepciones", false, e.message.split("\n").slice(0, 3).join(" "));
  for (const [i, ctx] of browser.contexts().entries()) for (const [j, p] of ctx.pages().entries()) await p.screenshot({ path: `${SHOTS}/debug-${i}-${j}.png`, fullPage: true }).catch(() => {});
} finally {
  await browser.close();
  await db.end();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones superadas`);
process.exit(failed.length ? 1 : 0);
