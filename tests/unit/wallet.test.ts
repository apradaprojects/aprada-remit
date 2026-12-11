import { describe, expect, it } from "vitest";
import { explorerTxUrl, isValidEvmAddress, isValidTronAddress, isValidTxHash, normalizeWalletAddress, walletHint } from "@/modules/beneficiaries/wallet";

describe("direcciones USDT", () => {
  it("TRON: Base58Check con prefijo 0x41", () => {
    expect(isValidTronAddress("TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t")).toBe(true);
    expect(isValidTronAddress("TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u")).toBe(false); // checksum
    expect(isValidTronAddress("tr7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t")).toBe(false);
    expect(isValidTronAddress("0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed")).toBe(false);
  });
  it("Ethereum: EIP-55 en mayúsculas/minúsculas mezcladas", () => {
    expect(isValidEvmAddress("0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed")).toBe(true);
    expect(isValidEvmAddress("0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed")).toBe(true);
    expect(isValidEvmAddress("0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD")).toBe(false);
    expect(isValidEvmAddress("0x0000000000000000000000000000000000000000")).toBe(false);
    expect(normalizeWalletAddress("ETHEREUM", " 0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed ")).toBe("0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed");
  });
  it("la red debe coincidir", () => {
    expect(normalizeWalletAddress("TRON", "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed")).toBeNull();
    expect(normalizeWalletAddress("ETHEREUM", "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t")).toBeNull();
  });
  it("pista, hash de transacción y explorador", () => {
    expect(walletHint("TRON", "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t")).toBe("TR7NHq…Lj6t");
    expect(walletHint("ETHEREUM", "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed")).toBe("0x5aAe…eAed");
    const h = "a".repeat(64);
    expect(isValidTxHash("TRON", h)).toBe(true);
    expect(isValidTxHash("ETHEREUM", h)).toBe(false);
    expect(explorerTxUrl("TRON", h)).toBe(`https://tronscan.org/#/transaction/${h}`);
    expect(explorerTxUrl("ETHEREUM", `0x${h}`)).toBe(`https://etherscan.io/tx/0x${h}`);
  });
});
