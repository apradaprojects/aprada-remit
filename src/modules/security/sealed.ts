import "server-only";
import { decryptField, encryptField, hashIdentifier, last4, normalizeIdentifier } from "@/lib/crypto";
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

/** Descifra un identificador para mostrarlo al personal autorizado (acceso auditado en BD). */
export function openIdentifier(enc: string | null | undefined): string | null {
  if (!enc) return null;
  return decryptField(enc, serverEnv().FIELD_ENCRYPTION_KEY);
}
