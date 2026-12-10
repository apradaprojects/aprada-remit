import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/lib/server-env";

/**
 * Cliente de sistema (salta RLS). SOLO para procesos de servidor sin usuario:
 * cron, informes, lectura pública controlada. Nunca para acciones de personal
 * (esas usan la sesión del usuario para que la auditoría registre al autor).
 */
export function createSystemClient() {
  return createClient(publicEnv.NEXT_PUBLIC_SUPABASE_URL, serverEnv().SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
