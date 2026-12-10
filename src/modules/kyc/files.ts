/**
 * Detección del tipo REAL de un fichero por su firma (magic bytes). No se confía en la
 * extensión ni en el Content-Type enviados por el navegador.
 */
export type AllowedUpload = { mime: "image/jpeg" | "image/png" | "image/webp" | "application/pdf"; ext: "jpg" | "png" | "webp" | "pdf" };

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function sniffUpload(bytes: Uint8Array): AllowedUpload | null {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a)
    return { mime: "image/png", ext: "png" };
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP")
    return { mime: "image/webp", ext: "webp" };
  if (b.length >= 5 && String.fromCharCode(...b.slice(0, 5)) === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  return null;
}

export const KYC_FILE_KINDS = ["document_front", "document_back", "selfie"] as const;
export type KycFileKind = (typeof KYC_FILE_KINDS)[number];
export const KYC_FILE_LABELS: Record<KycFileKind, string> = {
  document_front: "Documento (anverso)",
  document_back: "Documento (reverso)",
  selfie: "Selfie sosteniendo el documento",
};
