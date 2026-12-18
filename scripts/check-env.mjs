/**
 * Comprobación de variables antes de desplegar (no imprime ningún valor secreto).
 *   node --env-file=.env.production.local scripts/check-env.mjs
 *   (o en el hosting: `node scripts/check-env.mjs` como paso previo al build)
 * Sale con código 1 si algo impide un despliegue seguro.
 */
const env = process.env;
const appEnv = env.NEXT_PUBLIC_APP_ENV ?? "demo";
const prod = appEnv === "production" || appEnv === "staging";
const problems = [];
const warnings = [];
const need = (k, test, msg) => {
  const v = env[k];
  if (!v) problems.push(`${k}: falta`);
  else if (test && !test(v)) problems.push(`${k}: ${msg}`);
};

need("NEXT_PUBLIC_SUPABASE_URL", (v) => !prod || /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(v), "debe ser https://<ref>.supabase.co");
need("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", (v) => v.length > 20, "parece incompleta");
need("NEXT_PUBLIC_SITE_URL", (v) => !prod || v.startsWith("https://"), "debe usar https");
need("SUPABASE_SECRET_KEY", (v) => v.length > 20, "parece incompleta");
need("FIELD_ENCRYPTION_KEY", (v) => /^[A-Za-z0-9+/]{43}=$/.test(v), "debe ser 32 bytes en base64 (openssl rand -base64 32)");
need("FIELD_HASH_KEY", (v) => v.length >= 32, "mínimo 32 caracteres");
need("CRON_SECRET", (v) => v.length >= 32, "mínimo 32 caracteres");
need("PUBLIC_VIEW_HASH_KEY", (v) => v.length >= 32, "mínimo 32 caracteres");

if (prod) {
  if (env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.startsWith("sb_secret")) problems.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ¡es una clave secreta! Nunca en variables NEXT_PUBLIC_");
  for (const k of Object.keys(env)) {
    if (k.startsWith("NEXT_PUBLIC_") && /SECRET|SERVICE|PRIVATE|PASSWORD|API_KEY/i.test(k)) problems.push(`${k}: un secreto no puede ser NEXT_PUBLIC_`);
  }
  if (env.MAILPIT_API_URL) problems.push("MAILPIT_API_URL: solo para desarrollo local; quítala");
  const distinct = new Set([env.FIELD_HASH_KEY, env.CRON_SECRET, env.PUBLIC_VIEW_HASH_KEY].filter(Boolean));
  if (distinct.size < 3) problems.push("FIELD_HASH_KEY, CRON_SECRET y PUBLIC_VIEW_HASH_KEY deben ser distintas");
  if (env.STRIPE_SECRET_KEY || env.STRIPE_WEBHOOK_SECRET) {
    if (!/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY ?? "")) problems.push("STRIPE_SECRET_KEY: solo se admiten claves de PRUEBA (sk_test_… o rk_test_…) en la demo");
    if (!/^whsec_/.test(env.STRIPE_WEBHOOK_SECRET ?? "")) problems.push("STRIPE_WEBHOOK_SECRET: falta o no empieza por whsec_");
    if (env.STRIPE_API_BASE) problems.push("STRIPE_API_BASE: solo para pruebas locales; quítala");
  } else warnings.push("Sin STRIPE_SECRET_KEY/STRIPE_WEBHOOK_SECRET: el pago con tarjeta no se ofrece (solo transferencia)");
  const wa = ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"];
  const waSet = wa.filter((k) => env[k]);
  if (waSet.length > 0 && waSet.length < wa.length) problems.push(`WhatsApp: faltan ${wa.filter((k) => !env[k]).join(", ")} (o se ponen las 4 o ninguna)`);
  else if (waSet.length === wa.length) {
    if (!/^\d{5,20}$/.test(env.WHATSAPP_PHONE_NUMBER_ID)) problems.push("WHATSAPP_PHONE_NUMBER_ID: debe ser el id numérico del número");
    if ((env.WHATSAPP_VERIFY_TOKEN ?? "").length < 16) problems.push("WHATSAPP_VERIFY_TOKEN: mínimo 16 caracteres");
    if (!env.WHATSAPP_STATUS_TEMPLATE) warnings.push("Sin WHATSAPP_STATUS_TEMPLATE: los avisos fuera de la ventana de 24 h no se envían por WhatsApp");
  } else warnings.push("Sin credenciales de WhatsApp: el canal funciona solo en modo simulador");
  if (!env.BREVO_API_KEY || !env.REPORT_EMAIL_FROM) warnings.push("Sin BREVO_API_KEY/REPORT_EMAIL_FROM: el informe diario se genera pero queda «envío pendiente»");
}

console.log(`Entorno: ${appEnv}`);
for (const w of warnings) console.log(`⚠ ${w}`);
for (const p of problems) console.log(`✘ ${p}`);
if (problems.length) process.exit(1);
console.log("✔ Variables correctas para desplegar");
