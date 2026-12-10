import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

/**
 * Cifrado de campos sensibles (documentos de identidad, números de cuenta).
 * AES-256-GCM con IV aleatorio. Formato: v1.<iv b64>.<tag b64>.<ciphertext b64>
 * La clave se obtiene del gestor de secretos (FIELD_ENCRYPTION_KEY, 32 bytes base64).
 */
const VERSION = "v1";

function keyFrom(b64: string): Buffer {
  const key = Buffer.from(b64, "base64");
  if (key.length !== 32) throw new Error("La clave de cifrado debe tener 32 bytes");
  return key;
}

export function encryptField(plaintext: string, keyB64: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(keyB64), iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(".");
}

export function decryptField(payload: string, keyB64: string): string {
  const [version, ivB64, tagB64, ctB64] = payload.split(".");
  if (version !== VERSION || !ivB64 || !tagB64 || !ctB64) throw new Error("Formato cifrado no reconocido");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(keyB64), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()]).toString("utf8");
}

/** Normaliza identificadores antes de hashear (sin espacios, guiones ni puntos; mayúsculas). */
export function normalizeIdentifier(value: string): string {
  return value.replace(/[\s.\-]/g, "").toUpperCase();
}

/** HMAC-SHA256 determinista para buscar/duplicados sin descifrar. */
export function hashIdentifier(value: string, hashKey: string): string {
  return createHmac("sha256", hashKey).update(normalizeIdentifier(value)).digest("hex");
}

export function last4(value: string): string {
  return normalizeIdentifier(value).slice(-4);
}

export function maskIdentifier(lastFour: string | null | undefined): string {
  return lastFour ? `•••• ${lastFour}` : "—";
}
