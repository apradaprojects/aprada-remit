import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptField, encryptField, hashIdentifier, last4, maskIdentifier } from "@/lib/crypto";

const key = randomBytes(32).toString("base64");

describe("cifrado de campos sensibles", () => {
  it("cifra y descifra (AES-256-GCM) con IV aleatorio", () => {
    const a = encryptField("V-12.345.678", key);
    const b = encryptField("V-12.345.678", key);
    expect(a).not.toBe(b);
    expect(a.startsWith("v1.")).toBe(true);
    expect(decryptField(a, key)).toBe("V-12.345.678");
  });

  it("detecta manipulación del texto cifrado", () => {
    const enc = encryptField("01020000000000000000", key);
    const parts = enc.split(".");
    const ct = Buffer.from(parts[3], "base64");
    ct[0] ^= 0xff;
    parts[3] = ct.toString("base64");
    expect(() => decryptField(parts.join("."), key)).toThrow();
  });

  it("falla con otra clave", () => {
    const enc = encryptField("secreto", key);
    expect(() => decryptField(enc, randomBytes(32).toString("base64"))).toThrow();
  });

  it("hash determinista normalizado y últimos 4", () => {
    expect(hashIdentifier("v-12.345.678", "k".repeat(32))).toBe(hashIdentifier("V12345678", "k".repeat(32)));
    expect(last4("0102-0000-00-1234567890")).toBe("7890");
    expect(maskIdentifier("7890")).toBe("•••• 7890");
  });
});
