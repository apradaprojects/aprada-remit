import { describe, expect, it } from "vitest";
import { computeFee, computeQuote, formatMoney, round2, type FeeSchedule } from "@/lib/money";

const fee: FeeSchedule = { fixedAmount: "5", percent: "0", minFee: "0", maxFee: null, minSendAmount: "10", maxSendAmount: "5000" };

describe("computeQuote", () => {
  it("reproduce el ejemplo del encargo: 100 EUR, comisión 5, tasa 1000 → 95.000 VES", () => {
    const q = computeQuote("100", "1000", fee);
    expect(q.feeAmount.toFixed(2)).toBe("5.00");
    expect(q.netAmount.toFixed(2)).toBe("95.00");
    expect(q.receiveAmountVes.toFixed(2)).toBe("95000.00");
  });

  it("no pierde precisión con decimales (0.1 + 0.2)", () => {
    const q = computeQuote("10.30", "36.12345678", { ...fee, fixedAmount: "0.10" });
    expect(q.netAmount.toFixed(2)).toBe("10.20");
    expect(q.receiveAmountVes.toFixed(2)).toBe("368.46"); // 10.20 × 36.12345678 = 368.4592… → 368.46
  });

  it("redondea igual que PostgreSQL round(numeric, 2) (half up)", () => {
    expect(round2("1.005").toFixed(2)).toBe("1.01");
    expect(round2("2.675").toFixed(2)).toBe("2.68");
  });

  it("aplica porcentaje con mínimo y máximo", () => {
    const f: FeeSchedule = { fixedAmount: "1", percent: "2", minFee: "3", maxFee: "20", minSendAmount: "10", maxSendAmount: "5000" };
    expect(computeFee("50", f).toFixed(2)).toBe("3.00"); // 1 + 1 = 2 → mínimo 3
    expect(computeFee("500", f).toFixed(2)).toBe("11.00"); // 1 + 10
    expect(computeFee("5000", f).toFixed(2)).toBe("20.00"); // 101 → máximo 20
  });

  it("rechaza importes fuera de límites, negativos o con comisión mayor que el envío", () => {
    expect(() => computeQuote("5", "1000", fee)).toThrow(RangeError);
    expect(() => computeQuote("6000", "1000", fee)).toThrow(RangeError);
    expect(() => computeQuote("-10", "1000", fee)).toThrow();
    expect(() => computeQuote("100", "0", fee)).toThrow();
    expect(() => computeQuote("10", "1000", { ...fee, fixedAmount: "10" })).toThrow(RangeError);
  });

  it("formatea moneda en español", () => {
    expect(formatMoney("95000", "VES", "es")).toMatch(/95\.000,00\sVES/);
    expect(formatMoney("100", "EUR", "es")).toMatch(/100,00\s€/);
  });
});
