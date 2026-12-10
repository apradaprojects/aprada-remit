#!/usr/bin/env node
/**
 * Crea (o promueve) la cuenta del propietario como Superadministrador.
 *   node --env-file=.env.local scripts/create-superadmin.mjs propietario@dominio.com
 * Si el usuario no existe, se crea con una contraseña aleatoria que se muestra UNA sola vez.
 * En el primer acceso al Back Office deberá registrar su autenticador (MFA).
 */
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const email = process.argv[2];
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error("Uso: node --env-file=.env.local scripts/create-superadmin.mjs <email>");
  process.exit(1);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SECRET_KEY");
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false } });

let { data: existing } = await db.from("users").select("id").ilike("email", email).maybeSingle();
let password = null;
if (!existing) {
  password = `${randomBytes(12).toString("base64url")}Aa9`;
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { first_name: "Propietario", last_name: "APRADA", terms_accepted: true, privacy_accepted: true, terms_version: "staff" },
  });
  if (error) throw error;
  existing = { id: data.user.id };
}

const { data: role } = await db.from("admin_roles").select("id").eq("code", "super_admin").single();
await db.from("users").update({ account_type: "staff" }).eq("id", existing.id);
const { data: active } = await db
  .from("staff_role_assignments")
  .select("id")
  .eq("user_id", existing.id)
  .eq("role_id", role.id)
  .is("revoked_at", null)
  .maybeSingle();
if (!active) {
  const { error: assignError } = await db.from("staff_role_assignments").insert({ user_id: existing.id, role_id: role.id });
  if (assignError) throw assignError;
}

console.log(`✔ ${email} es Superadministrador.`);
if (password) console.log(`  Contraseña temporal (cámbiala tras el primer acceso): ${password}`);
