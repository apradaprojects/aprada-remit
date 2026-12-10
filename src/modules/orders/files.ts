import "server-only";
import { createHash } from "node:crypto";
import { MAX_UPLOAD_BYTES, sniffUpload } from "@/modules/kyc/files";

export type ReadUpload =
  | { ok: true; bytes: Uint8Array; ext: string; mime: string; sha256: string; name: string; size: number }
  | { ok: false; status: number; error: string };

/** Lee y valida un fichero subido: tamaño, firma real (no la extensión) y huella SHA-256. */
export async function readUpload(file: FormDataEntryValue | null): Promise<ReadUpload> {
  if (!(file instanceof File)) return { ok: false, status: 400, error: "Adjunta un fichero." };
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, status: 413, error: "El fichero debe pesar como máximo 10 MB." };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffUpload(bytes);
  if (!type) return { ok: false, status: 415, error: "Formato no admitido. Usa JPG, PNG, WEBP o PDF." };
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const name = (file.name || `comprobante.${type.ext}`).replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120);
  return { ok: true, bytes, ext: type.ext, mime: type.mime, sha256, name, size: file.size };
}

export const ORDER_FILE_PATH = /^[0-9a-f-]{36}\/orders\/[0-9a-f-]{36}\/(payout-)?[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
