/** MarketDataService: criterios de calidad y estadísticas. Funciones puras. */
import Decimal from "decimal.js";
import type { P2PAd, TradeType } from "./types";

export interface QualityCriteria {
  minMonthOrders: number;
  minFinishRate: number;
  minPositiveRate: number;
  merchantsOnly: boolean;
}

export type QualifiedAd = P2PAd & { qualified: boolean; reasons: string[] };

export function qualify(ads: P2PAd[], c: QualityCriteria): QualifiedAd[] {
  return ads.map((ad) => {
    const reasons: string[] = [];
    const check = (value: number | null, min: number, low: string, missing: string) => {
      if (min <= 0) return;
      if (value === null) reasons.push(missing);
      else if (value < min) reasons.push(low);
    };
    check(ad.monthOrders, c.minMonthOrders, "pocas operaciones", "sin dato de operaciones");
    check(ad.finishRate, c.minFinishRate, "baja finalización", "sin dato de finalización");
    check(ad.positiveRate, c.minPositiveRate, "baja valoración", "sin dato de valoración");
    if (c.merchantsOnly && !ad.isMerchant) reasons.push("no es comerciante");
    return { ...ad, qualified: reasons.length === 0, reasons };
  });
}

/** El más competitivo primero: el más barato si el usuario compra, el más caro si vende. */
export function sortByCompetitiveness<T extends { price: string }>(ads: T[], tradeType: TradeType): T[] {
  return [...ads].sort((a, b) => new Decimal(a.price).comparedTo(b.price) * (tradeType === "BUY" ? 1 : -1));
}

export type Metric = "best" | "median" | "average";

/** `prices` ya ordenados por competitividad; se usan los `topN` primeros. */
export function metricOf(prices: Decimal.Value[], metric: Metric, topN = prices.length): Decimal | null {
  const top = prices.slice(0, topN).map((p) => new Decimal(p));
  if (top.length === 0) return null;
  if (metric === "best") return top[0];
  if (metric === "average") return Decimal.sum(...top).dividedBy(top.length).toDecimalPlaces(8);
  const s = [...top].sort((a, b) => a.comparedTo(b));
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : s[mid - 1].plus(s[mid]).dividedBy(2).toDecimalPlaces(8);
}

export function computeStats(ads: QualifiedAd[], tradeType: TradeType) {
  const prices = sortByCompetitiveness(ads.filter((a) => a.qualified), tradeType).map((a) => a.price);
  const sorted = [...prices].sort((a, b) => new Decimal(a).comparedTo(b));
  return {
    total: ads.length,
    qualified: prices.length,
    best: metricOf(prices, "best")?.toString() ?? null,
    median: metricOf(prices, "median")?.toString() ?? null,
    average: metricOf(prices, "average")?.toString() ?? null,
    min: sorted[0] ?? null,
    max: sorted.at(-1) ?? null,
  };
}

/** Diferencial entre comprar (BUY) y vender (SELL) un USDT, en % sobre el precio de venta. */
export function spreadPercent(bestBuy: Decimal.Value | null, bestSell: Decimal.Value | null): number | null {
  if (bestBuy == null || bestSell == null) return null;
  const sell = new Decimal(bestSell);
  if (sell.lte(0)) return null;
  return new Decimal(bestBuy).minus(sell).dividedBy(sell).times(100).toDecimalPlaces(4).toNumber();
}
