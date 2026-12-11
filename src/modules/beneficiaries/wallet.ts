import { sha256 } from "@noble/hashes/sha2.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

/**
 * Validación de direcciones USDT en las dos redes admitidas.
 *  - TRON (TRC-20): Base58Check, 25 bytes = 0x41 + 20 bytes + 4 de checksum (doble SHA-256).
 *  - Ethereum (ERC-20): 0x + 40 hex; si mezcla mayúsculas y minúsculas debe cumplir EIP-55.
 * Un envío a una dirección mal escrita o de otra red se pierde: por eso se valida
 * el checksum antes de cifrar y guardar.
 */
export const CRYPTO_NETWORKS = ["TRON", "ETHEREUM"] as const;
export type CryptoNetwork = (typeof CRYPTO_NETWORKS)[number];

export const NETWORK_LABELS: Record<CryptoNetwork, string> = {
  TRON: "TRON (TRC-20)",
  ETHEREUM: "Ethereum (ERC-20)",
};

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58Decode(s: string): Uint8Array | null {
  const B0 = BigInt(0);
  const B8 = BigInt(8);
  const B58N = BigInt(58);
  const BFF = BigInt(255);
  let n = B0;
  for (const ch of s) {
    const i = B58.indexOf(ch);
    if (i < 0) return null;
    n = n * B58N + BigInt(i);
  }
  const body: number[] = [];
  while (n > B0) {
    body.unshift(Number(n & BFF));
    n >>= B8;
  }
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  return Uint8Array.from([...new Array<number>(zeros).fill(0), ...body]);
}

export function isValidTronAddress(address: string): boolean {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) return false;
  const raw = base58Decode(address);
  if (!raw || raw.length !== 25 || raw[0] !== 0x41) return false;
  const check = sha256(sha256(raw.subarray(0, 21))).subarray(0, 4);
  return check.every((b, i) => b === raw[21 + i]);
}

export function toEip55(address: string): string {
  const lower = address.slice(2).toLowerCase();
  const hash = bytesToHex(keccak_256(utf8ToBytes(lower)));
  let out = "0x";
  for (let i = 0; i < 40; i++) out += parseInt(hash[i], 16) >= 8 ? lower[i].toUpperCase() : lower[i];
  return out;
}

export function isValidEvmAddress(address: string): boolean {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return false;
  const body = address.slice(2);
  if (body === body.toLowerCase() || body === body.toUpperCase()) return !/^0+$/.test(body);
  return toEip55(address) === address;
}

/** Devuelve la dirección normalizada (EIP-55 en Ethereum) o null si no es válida para la red. */
export function normalizeWalletAddress(network: CryptoNetwork, raw: string): string | null {
  const a = raw.trim();
  if (network === "TRON") return isValidTronAddress(a) ? a : null;
  return isValidEvmAddress(a) ? toEip55(a) : null;
}

/** Pista visible: TQ7xAb…9aB2 / 0xAbCd…12eF (la dirección completa va cifrada). */
export function walletHint(network: CryptoNetwork, address: string): string {
  return network === "TRON" ? `${address.slice(0, 6)}…${address.slice(-4)}` : `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** Enlace al explorador público de la red para comprobar una transacción. */
export function explorerTxUrl(network: string | null | undefined, txHash: string): string | null {
  if (network === "TRON" && /^[0-9a-f]{64}$/i.test(txHash)) return `https://tronscan.org/#/transaction/${txHash.toLowerCase()}`;
  if (network === "ETHEREUM" && /^0x[0-9a-f]{64}$/i.test(txHash)) return `https://etherscan.io/tx/${txHash.toLowerCase()}`;
  return null;
}

export function isValidTxHash(network: CryptoNetwork, txHash: string): boolean {
  return network === "TRON" ? /^[0-9a-fA-F]{64}$/.test(txHash.trim()) : /^0x[0-9a-fA-F]{64}$/.test(txHash.trim());
}
