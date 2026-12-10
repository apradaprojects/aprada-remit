import "server-only";
import { encryptField, hashIdentifier, last4, normalizeIdentifier } from "@/lib/crypto";
import { serverEnv } from "@/lib/server-env";

export interface SealedIdentifier {
  enc: string;
  hash: string;
  last4: string;
}

/**
 * Cifra un identificador sensible (documento, número de cuenta) antes de enviarlo a la BD.
 * La base de datos solo recibe: texto cifrado (AES-256-GCM), HMAC para duplicados y últimos 4.
 */
export function sealIdentifier(value: string): SealedIdentifier {
  const env = serverEnv();
  const normalized = normalizeIdentifier(value);
  return {
    enc: encryptField(normalized, env.FIELD_ENCRYPTION_KEY),
    hash: hashIdentifier(normalized, env.FIELD_HASH_KEY),
    last4: last4(normalized),
  };
}
