/**
 * RateCalculationEngine. La fórmula depende de la dirección de la operación:
 *  · usdt_sell (YUYO vende USDT): referencia × (1 + margen) + fijo + ajuste; redondeo al alza.
 *  · usdt_buy  (YUYO compra USDT): referencia × (1 − margen) − fijo + ajuste; redondeo a la baja.
 *  · corridor  (cliente envía EUR/USD/CAD y se entregan VES):
 *        referencia = venta de USDT en VES ÷ compra de USDT en la divisa de origen
 *        tasa = referencia × (1 − margen) − fijo + ajuste; redondeo a la baja.
 */
import Decimal from "decimal.js";

export type RuleKind = "corridor" | "usdt_sell" | "usdt_buy";

export interface PricingRule {
  kind: RuleKind;
  marginPercent: Decimal.Value;
  fixedMargin: Decimal.Value;
  adjustment: Decimal.Value;
  roundingStep: Decimal.Value;
  roundingMode: "house" | "nearest";
  minPrice: Decimal.Value | null;
  maxPrice: Decimal.Value | null;
}

export type PriceWarning = "min_applied" | "max_applied" | "against_house" | "not_positive";

export interface PriceResult {
  reference: Decimal;
  price: Decimal | null;
  warnings: PriceWarning[];
}

export function corridorReference(sellVes: Decimal.Value, buySource: Decimal.Value): Decimal {
  const buy = new Decimal(buySource);
  if (buy.lte(0)) throw new Error("Precio de compra no válido");
  return new Decimal(sellVes).dividedBy(buy).toDecimalPlaces(8);
}

export function computePrice(rule: PricingRule, reference: Decimal.Value): PriceResult {
  const ref = new Decimal(reference);
  if (!ref.isFinite() || ref.lte(0)) throw new Error("Referencia no válida");
  const up = rule.kind === "usdt_sell"; // YUYO cobra más; en los demás casos entrega menos
  const margin = new Decimal(rule.marginPercent).dividedBy(100);
  const fixed = new Decimal(rule.fixedMargin);
  let price = up ? ref.times(margin.plus(1)).plus(fixed) : ref.times(new Decimal(1).minus(margin)).minus(fixed);
  price = price.plus(rule.adjustment);

  const step = new Decimal(rule.roundingStep);
  if (step.lte(0)) throw new Error("Redondeo no válido");
  const mode = rule.roundingMode === "nearest" ? Decimal.ROUND_HALF_UP : up ? Decimal.ROUND_CEIL : Decimal.ROUND_FLOOR;
  price = price.dividedBy(step).toDecimalPlaces(0, mode).times(step);

  const warnings: PriceWarning[] = [];
  if (rule.minPrice != null && price.lt(rule.minPrice)) {
    price = new Decimal(rule.minPrice);
    warnings.push("min_applied");
  }
  if (rule.maxPrice != null && price.gt(rule.maxPrice)) {
    price = new Decimal(rule.maxPrice);
    warnings.push("max_applied");
  }
  if (price.lte(0)) return { reference: ref, price: null, warnings: [...warnings, "not_positive"] };
  if (up ? price.lt(ref) : price.gt(ref)) warnings.push("against_house");
  return { reference: ref, price: price.toDecimalPlaces(8), warnings };
}

export const WARNING_LABEL: Record<PriceWarning, string> = {
  min_applied: "Se aplicó el límite mínimo",
  max_applied: "Se aplicó el límite máximo",
  against_house: "Atención: el precio queda peor que el mercado para YUYO (pérdida)",
  not_positive: "La fórmula da un precio nulo o negativo",
};
