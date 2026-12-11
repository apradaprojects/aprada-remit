import { z } from "zod";
import { CRYPTO_NETWORKS, NETWORK_LABELS, normalizeWalletAddress } from "./wallet";

/**
 * Reglas de formato de Venezuela. Se validan en servidor ANTES de cifrar
 * (la BD solo ve el texto cifrado y vuelve a comprobar estructura y propiedad).
 */
export const VE_DOCUMENT_TYPES = ["V", "E", "J", "P", "G"] as const;
export type VeDocumentType = (typeof VE_DOCUMENT_TYPES)[number];

export const VE_DOCUMENT_LABELS: Record<VeDocumentType, string> = {
  V: "V · Cédula venezolana",
  E: "E · Cédula de extranjero",
  J: "J · RIF jurídico",
  P: "P · Pasaporte",
  G: "G · RIF gubernamental",
};

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

/** Cédula/RIF: V/E 5–9 dígitos; J/G 8–10 dígitos (RIF con dígito verificador); P alfanumérico 6–12. */
export function isValidVeDocument(type: VeDocumentType, raw: string): boolean {
  const v = raw.replace(/[\s.\-]/g, "").toUpperCase();
  switch (type) {
    case "V":
    case "E":
      return /^[0-9]{5,9}$/.test(v);
    case "J":
    case "G":
      return /^[0-9]{8,10}$/.test(v);
    case "P":
      return /^[A-Z0-9]{6,12}$/.test(v);
  }
}

/** Cuenta bancaria venezolana: 20 dígitos y los 4 primeros = código del banco. */
export function isValidVeAccount(bankCode: string, raw: string): boolean {
  const digits = onlyDigits(raw);
  return /^[0-9]{20}$/.test(digits) && digits.startsWith(bankCode);
}

/** Pago Móvil: móvil venezolano (0412/0414/0416/0424/0426/0422…) → +58XXXXXXXXXX */
export function normalizeVePhone(raw: string): string | null {
  let d = onlyDigits(raw);
  if (d.startsWith("58")) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  if (!/^4[0-9]{9}$/.test(d)) return null;
  return `+58${d}`;
}

const name = z.string().trim().min(1, "Obligatorio").max(80);

export const payoutSchema = z.discriminatedUnion("payoutMethod", [
  z.object({
    payoutMethod: z.literal("bank_transfer"),
    bankCode: z.string().regex(/^[0-9]{4}$/, "Selecciona un banco"),
    accountType: z.enum(["corriente", "ahorro"]),
    accountNumber: z.string().trim().min(1, "Obligatorio"),
  }),
  z.object({
    payoutMethod: z.literal("pago_movil"),
    bankCode: z.string().regex(/^[0-9]{4}$/, "Selecciona un banco"),
    phone: z.string().trim().min(1, "Obligatorio"),
  }),
  z.object({
    payoutMethod: z.literal("crypto_wallet"),
    cryptoNetwork: z.enum(CRYPTO_NETWORKS, "Selecciona la red"),
    walletAddress: z.string().trim().min(1, "Obligatorio").max(64),
  }),
]);

export const beneficiarySchema = z.object({
  firstName: name,
  lastName: name,
  alias: z.string().trim().max(60).optional().default(""),
  documentType: z.enum(VE_DOCUMENT_TYPES),
  documentNumber: z.string().trim().min(1, "Obligatorio"),
});

export type PayoutInput = z.infer<typeof payoutSchema>;

/** Valida la parte de cobro; devuelve errores por campo o los datos normalizados. */
export function checkPayout(input: PayoutInput):
  | { ok: true; accountNumber?: string; phone?: string; walletAddress?: string }
  | { ok: false; field: string; message: string } {
  if (input.payoutMethod === "crypto_wallet") {
    const address = normalizeWalletAddress(input.cryptoNetwork, input.walletAddress);
    if (!address) {
      return {
        ok: false,
        field: "walletAddress",
        message: `Dirección no válida para ${NETWORK_LABELS[input.cryptoNetwork]}. Cópiala de nuevo desde la wallet y comprueba la red.`,
      };
    }
    return { ok: true, walletAddress: address };
  }
  if (input.payoutMethod === "bank_transfer") {
    if (!isValidVeAccount(input.bankCode, input.accountNumber)) {
      return { ok: false, field: "accountNumber", message: "La cuenta debe tener 20 dígitos y empezar por el código del banco." };
    }
    return { ok: true, accountNumber: onlyDigits(input.accountNumber) };
  }
  const phone = normalizeVePhone(input.phone);
  if (!phone) return { ok: false, field: "phone", message: "Teléfono móvil venezolano no válido (p. ej. 0414 123 4567)." };
  return { ok: true, phone };
}
