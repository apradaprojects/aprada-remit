import { describe, expect, it } from "vitest";
import { currencyForCountry, currencyFromLocales, isSourceCurrency } from "@/lib/region";

describe("moneda de envío según el país", () => {
  it("Canadá → CAD, EE. UU. → USD, Europa → EUR", () => {
    expect(currencyForCountry("CA")).toBe("CAD");
    expect(currencyForCountry("us")).toBe("USD");
    expect(currencyForCountry("ES")).toBe("EUR");
    expect(currencyForCountry("DE")).toBe("EUR");
  });
  it("país desconocido o vacío → sin decisión", () => {
    expect(currencyForCountry("VE")).toBeNull();
    expect(currencyForCountry("")).toBeNull();
    expect(currencyForCountry(null)).toBeNull();
  });
  it("respaldo por idioma del navegador", () => {
    expect(currencyFromLocales(["fr-CA", "fr"])).toBe("CAD");
    expect(currencyFromLocales(["en-US"])).toBe("USD");
    expect(currencyFromLocales(["es-ES"])).toBe("EUR");
    expect(currencyFromLocales(["es", "es-419"])).toBeNull();
  });
  it("solo acepta monedas de envío válidas en la cookie", () => {
    expect(isSourceCurrency("CAD")).toBe(true);
    expect(isSourceCurrency("VES")).toBe(false);
    expect(isSourceCurrency(undefined)).toBe(false);
  });
});
