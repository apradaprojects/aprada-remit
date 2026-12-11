import "server-only";
import { z } from "zod";

/** Secretos de servidor. Se validan en el primer uso para no romper el build sin ellos. */
const serverSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(20, "SUPABASE_SECRET_KEY no configurada"),
  FIELD_ENCRYPTION_KEY: z
    .string()
    .regex(/^[A-Za-z0-9+/]{43}=$/, "FIELD_ENCRYPTION_KEY debe ser 32 bytes en base64"),
  FIELD_HASH_KEY: z.string().min(32, "FIELD_HASH_KEY debe tener al menos 32 caracteres"),
  CRON_SECRET: z.string().min(32).optional(),
  PUBLIC_VIEW_HASH_KEY: z.string().min(32).optional(),
});

let cached: z.infer<typeof serverSchema> | null = null;

export function serverEnv() {
  if (!cached) cached = serverSchema.parse(process.env);
  return cached;
}
