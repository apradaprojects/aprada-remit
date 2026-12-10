import { describe, expect, it } from "vitest";
import { madridLocalToIso, toMadridLocalInput } from "@/lib/time";
import { checkPayout, isValidVeAccount, isValidVeDocument, normalizeVePhone } from "@/modules/beneficiaries/validation";
import { sniffUpload } from "@/modules/kyc/files";
import { rpcErrorCode, rpcErrorMessage } from "@/modules/security/rpc-error";

describe("hora de Madrid (programación de tasas)", () => {
  it("invierno CET (UTC+1) y verano CEST (UTC+2)", () => {
    expect(madridLocalToIso("2027-01-15T08:00")).toBe("2027-01-15T07:00:00.000Z");
    expect(madridLocalToIso("2027-07-15T08:00")).toBe("2027-07-15T06:00:00.000Z");
  });
  it("días de cambio de hora", () => {
    // 28-mar-2027: a las 02:00 pasa a 03:00 ; 31-oct-2027: a las 03:00 vuelve a 02:00
    expect(madridLocalToIso("2027-03-28T08:00")).toBe("2027-03-28T06:00:00.000Z");
    expect(madridLocalToIso("2027-10-31T08:00")).toBe("2027-10-31T07:00:00.000Z");
  });
  it("ida y vuelta", () => {
    expect(toMadridLocalInput(new Date("2027-07-15T06:00:00Z"))).toBe("2027-07-15T08:00");
  });
});

describe("validación Venezuela", () => {
  it("cuenta de 20 dígitos con prefijo del banco", () => {
    expect(isValidVeAccount("0134", "0134-0000-11-2222333344")).toBe(true);
    expect(isValidVeAccount("0102", "01340000112222333344")).toBe(false);
    expect(isValidVeAccount("0134", "0134000011222233334")).toBe(false);
  });
  it("cédulas y RIF", () => {
    expect(isValidVeDocument("V", "12.345.678")).toBe(true);
    expect(isValidVeDocument("V", "12ab")).toBe(false);
    expect(isValidVeDocument("J", "123456789")).toBe(true);
    expect(isValidVeDocument("P", "AB123456")).toBe(true);
  });
  it("teléfono de Pago Móvil", () => {
    expect(normalizeVePhone("0414 123 4567")).toBe("+584141234567");
    expect(normalizeVePhone("+58 412-1234567")).toBe("+584121234567");
    expect(normalizeVePhone("0212 1234567")).toBeNull();
  });
  it("checkPayout devuelve el campo con error", () => {
    expect(checkPayout({ payoutMethod: "bank_transfer", bankCode: "0134", accountType: "corriente", accountNumber: "1" })).toMatchObject({ ok: false, field: "accountNumber" });
    expect(checkPayout({ payoutMethod: "pago_movil", bankCode: "0102", phone: "04141234567" })).toEqual({ ok: true, phone: "+584141234567" });
  });
});

describe("subidas: tipo real por firma", () => {
  it("reconoce JPG, PNG, WEBP y PDF y rechaza el resto", () => {
    expect(sniffUpload(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe("jpg");
    expect(sniffUpload(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.ext).toBe("png");
    expect(sniffUpload(new TextEncoder().encode("RIFF1234WEBPVP8 "))?.ext).toBe("webp");
    expect(sniffUpload(new TextEncoder().encode("%PDF-1.7"))?.ext).toBe("pdf");
    expect(sniffUpload(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffUpload(new TextEncoder().encode("MZ\x90\x00"))).toBeNull();
  });
});

describe("errores de RPC", () => {
  it("muestra mensajes de negocio y oculta errores internos", () => {
    expect(rpcErrorMessage({ code: "P0001", message: "OUT_OF_RANGE: el importe debe estar entre 20 y 3000 EUR." })).toBe("el importe debe estar entre 20 y 3000 EUR.");
    expect(rpcErrorCode({ message: "DEVIATION: x" })).toBe("DEVIATION");
    expect(rpcErrorMessage({ code: "23505", message: "duplicate key value violates unique constraint \"x\"" })).not.toContain("constraint");
  });
});
