import Decimal from "decimal.js";

/**
 * Aritmética monetaria exacta. Nunca usar `number` para importes.
 * Redondeo bancario NO: se usa ROUND_HALF_UP para coincidir con round() de PostgreSQL numeric.
 */
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export const SOURCE_CURRENCIES = ["EUR", "USD", "CAD"] as const;
export type SourceCurrency = (typeof SOURCE_CURRENCIES)[number];
export type CurrencyCode = SourceCurrency | "VES" | "USDT";

export function toDecimal(value: Decimal.Value): Decimal {
  const d = new Decimal(value);
  if (!d.isFinite()) throw new Error("Importe no válido");
  return d;
}

/** Redondea a 2 decimales (importes) */
export function round2(value: Decimal.Value): Decimal {
  return toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export interface FeeSchedule {
  fixedAmount: Decimal.Value;
  percent: Decimal.Value; // 1.5 = 1,5 %
  minFee: Decimal.Value;
  maxFee: Decimal.Value | null;
  minSendAmount: Decimal.Value;
  maxSendAmount: Decimal.Value;
}

export function computeFee(sendAmount: Decimal.Value, fee: FeeSchedule): Decimal {
  const send = toDecimal(sendAmount);
  let value = toDecimal(fee.fixedAmount).plus(send.times(toDecimal(fee.percent)).dividedBy(100));
  value = Decimal.max(value, toDecimal(fee.minFee));
  if (fee.maxFee !== null) value = Decimal.min(value, toDecimal(fee.maxFee));
  return round2(value);
}

export interface QuoteBreakdown {
  sendAmount: Decimal;
  feeAmount: Decimal;
  netAmount: Decimal;
  rateApplied: Decimal;
  receiveAmount: Decimal;
}

/**
 * Cálculo de referencia de una cotización. El servidor (y la BD con sus CHECK)
 * es la autoridad: esta función existe para la vista previa y para las pruebas.
 *   neto = enviado − comisión ;  recibe = round(neto × tasa, 2)
 */
export function computeQuote(sendAmount: Decimal.Value, rate: Decimal.Value, fee: FeeSchedule): QuoteBreakdown {
  const send = round2(sendAmount);
  const rateApplied = toDecimal(rate);
  if (send.lte(0)) throw new Error("El importe debe ser positivo");
  if (rateApplied.lte(0)) throw new Error("Tasa no válida");
  if (send.lt(toDecimal(fee.minSendAmount)) || send.gt(toDecimal(fee.maxSendAmount))) {
    throw new RangeError("Importe fuera de los límites permitidos");
  }
  const feeAmount = computeFee(send, fee);
  const netAmount = send.minus(feeAmount);
  if (netAmount.lte(0)) throw new RangeError("La comisión supera el importe enviado");
  return {
    sendAmount: send,
    feeAmount,
    netAmount,
    rateApplied,
    receiveAmount: round2(netAmount.times(rateApplied)),
  };
}

const LOCALE_BY_LANG = { es: "es-ES", en: "en-US" } as const;

export function formatMoney(value: Decimal.Value, currency: CurrencyCode, lang: "es" | "en" = "es"): string {
  const amount = toDecimal(value).toNumber(); // solo para presentación
  if (currency === "USDT") {
    return `${new Intl.NumberFormat(LOCALE_BY_LANG[lang], { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)} USDT`;
  }
  return new Intl.NumberFormat(LOCALE_BY_LANG[lang], {
    style: "currency",
    currency,
    currencyDisplay: currency === "VES" ? "code" : "symbol",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatRate(value: Decimal.Value, lang: "es" | "en" = "es"): string {
  return new Intl.NumberFormat(LOCALE_BY_LANG[lang], { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(
    toDecimal(value).toNumber(),
  );
}
