import { maskIdentifier } from "@/lib/crypto";

export type AccountRow = {
  payout_method: string;
  bank_code: string | null;
  account_type: string | null;
  crypto_network?: string | null;
  wallet_address_hint?: string | null;
  account_last4: string | null;
  pago_movil_phone: string | null;
};

export function maskPhone(phone: string | null): string {
  if (!phone) return "—";
  return `${phone.slice(0, 6)}•••${phone.slice(-2)}`;
}

export function describeAccount(a: AccountRow, bankName?: string): string {
  if (a.payout_method === "crypto_wallet") {
    return `Wallet USDT · ${a.crypto_network === "ETHEREUM" ? "Ethereum (ERC-20)" : "TRON (TRC-20)"} · ${a.wallet_address_hint ?? "—"}`;
  }
  const bank = bankName ?? a.bank_code ?? "—";
  if (a.payout_method === "pago_movil") return `Pago Móvil · ${bank} · ${maskPhone(a.pago_movil_phone)}`;
  return `${a.account_type === "ahorro" ? "Ahorro" : "Corriente"} · ${bank} · ${maskIdentifier(a.account_last4)}`;
}
