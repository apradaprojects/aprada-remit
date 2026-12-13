import { maskIdentifier } from "@/lib/crypto";

export type BeneficiarySnapshot = {
  first_name: string;
  last_name: string;
  document_type: string;
  document_last4: string;
  payout_method: string;
  bank_code: string | null;
  bank_name: string | null;
  account_type: string | null;
  crypto_network?: string | null;
  wallet_address_hint?: string | null;
  account_last4: string | null;
  pago_movil_phone_masked: string | null;
  account_version: number;
};

export type PaymentInstructions = {
  method?: "bank_transfer" | "card";
  bank: string;
  holder: string;
  amount: number | string;
  currency: "EUR" | "USD" | "CAD";
  concept: string;
  details: Record<string, string> | null;
};

/** Nombre del beneficiario y cuenta tal como quedaron congelados al crear la orden (enmascarados) */
export function describeSnapshot(s: BeneficiarySnapshot) {
  const bank = s.bank_name ?? s.bank_code ?? "—";
  const account =
    s.payout_method === "crypto_wallet"
      ? `Wallet USDT · ${s.crypto_network === "ETHEREUM" ? "Ethereum (ERC-20)" : "TRON (TRC-20)"} · ${s.wallet_address_hint ?? "—"}`
      : s.payout_method === "pago_movil"
      ? `Pago Móvil · ${bank} · ${s.pago_movil_phone_masked ?? "—"}`
      : `${s.account_type === "ahorro" ? "Ahorro" : "Corriente"} · ${bank} · ${maskIdentifier(s.account_last4)}`;
  return {
    name: `${s.first_name} ${s.last_name}`,
    document: `${s.document_type}-${maskIdentifier(s.document_last4)}`,
    account,
  };
}

export const PAYMENT_DETAIL_LABELS: Record<string, string> = {
  iban: "IBAN",
  bic: "BIC / SWIFT",
  account_number: "Número de cuenta",
  routing_number: "Routing number",
  institution_number: "Número de institución",
  transit_number: "Número de tránsito (sucursal)",
  holder: "Titular",
  bank: "Banco",
  address: "Dirección del banco",
};
