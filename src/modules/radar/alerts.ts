/** MarketAlertService: decide qué condiciones están activas. Funciones puras. */
import Decimal from "decimal.js";

export interface AlertThresholds {
  price_change_percent: number;
  dispersion_percent: number;
  rate_gap_percent: number;
}
export const DEFAULT_THRESHOLDS: AlertThresholds = { price_change_percent: 3, dispersion_percent: 5, rate_gap_percent: 3 };

export type AlertKind = "price_jump" | "dispersion" | "no_ads" | "connection" | "stale" | "rate_gap";
export interface AlertState {
  kind: AlertKind;
  active: boolean;
  severity: "warning" | "critical";
  message: string;
}

export const pct = (a: Decimal.Value, b: Decimal.Value) => new Decimal(a).dividedBy(b).minus(1).times(100).toNumber();
const fmt = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 2 });

export function marketAlerts(input: {
  label: string;
  error: string | null;
  stats: { qualified: number; median: string | null; min: string | null; max: string | null } | null;
  previousMedian: string | null;
  thresholds: AlertThresholds;
}): AlertState[] {
  const { label, error, stats, previousMedian, thresholds: t } = input;
  if (error || !stats) {
    return [{ kind: "connection", active: true, severity: "critical", message: `${label}: ${error ?? "sin respuesta"}` }];
  }
  const jump = stats.median && previousMedian ? pct(stats.median, previousMedian) : null;
  const spread = stats.median && stats.min && stats.max
    ? new Decimal(stats.max).minus(stats.min).dividedBy(stats.median).times(100).toNumber() : null;
  return [
    { kind: "connection", active: false, severity: "critical", message: "" },
    { kind: "no_ads", active: stats.qualified === 0, severity: "warning", message: `${label}: ningún anuncio cumple los criterios` },
    {
      kind: "price_jump", active: jump !== null && Math.abs(jump) > t.price_change_percent, severity: "warning",
      message: `${label}: la mediana varió ${fmt(jump ?? 0)} % desde la consulta anterior`,
    },
    {
      kind: "dispersion", active: spread !== null && spread > t.dispersion_percent, severity: "warning",
      message: `${label}: ${fmt(spread ?? 0)} % entre el anuncio más barato y el más caro`,
    },
  ];
}

/** Compara la tasa YUYO activa con lo que la regla calcula hoy. Por encima de la referencia = pérdida. */
export function rateGapAlert(input: {
  name: string;
  activeRate: Decimal.Value | null;
  price: Decimal.Value | null;
  reference: Decimal.Value;
  thresholds: AlertThresholds;
}): AlertState {
  const { name, activeRate, price, reference, thresholds: t } = input;
  if (activeRate == null || price == null) return { kind: "rate_gap", active: false, severity: "warning", message: "" };
  const gap = pct(activeRate, price);
  const loss = new Decimal(activeRate).gt(reference);
  return {
    kind: "rate_gap",
    active: loss || Math.abs(gap) > t.rate_gap_percent,
    severity: loss ? "critical" : "warning",
    message: loss
      ? `${name}: la tasa activa supera la referencia de mercado (${fmt(pct(activeRate, reference))} %). Riesgo de pérdida.`
      : `${name}: la tasa activa difiere ${fmt(gap)} % de la propuesta actual`,
  };
}
