/** Estructura del resumen generado en SQL por app.build_daily_fx_report (daily_fx_reports.summary). */
export type ReportSource = {
  code: string;
  name: string;
  kind: string;
  base: string;
  quote: string;
  method: string;
  value: number | null;
  observed_at: string | null;
  age_minutes: number | null;
  freshness: "fresh" | "stale" | "no_data";
  value_24h_ago: number | null;
  change_24h_percent: number | null;
  min7: number | null;
  max7: number | null;
  last_error: string | null;
};

export type Proposal =
  | { status: "unavailable"; source?: string; reason: string }
  | {
      status: "proposed";
      source: string;
      reference_value: number;
      reference_observed_at: string;
      margin_percent: number;
      rate: number;
      active_rate: number | null;
      vs_active_percent: number | null;
      scenarios: { margin_percent: number; rate: number }[];
    };

export type DailyReportSummary = {
  report_date: string;
  timezone: string;
  cutoff: string;
  generated_at: string;
  environment: string;
  sources: ReportSource[];
  usd_gap: { min_source: string; min_value: number; max_source: string; max_value: number; gap_percent: number } | null;
  commercial_rates: { currency: string; rate: number; reference_rate: number | null; reference_source: string | null; margin_percent: number; activated_at: string }[];
  proposals: Partial<Record<"EUR" | "USD" | "CAD", Proposal>>;
  activity: {
    date: string;
    orders_created: number;
    payouts_sent: number;
    open_orders: number;
    by_currency: { currency: string; send_volume: number; ves_paid: number; fees: number; fx_margin: number }[];
  };
  liquidity_ves: { available: number; reserved: number; accounts: number };
  alerts: string[];
};

export const FRESHNESS_LABEL: Record<ReportSource["freshness"], string> = {
  fresh: "Actual",
  stale: "Antiguo",
  no_data: "Sin datos",
};

const nf = (min: number, max: number) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: "always" });

export const fmtRate = (v: number | null | undefined) => (v == null ? "—" : nf(2, 4).format(Number(v)));
export const fmtAmount = (v: number | null | undefined) => (v == null ? "—" : nf(2, 2).format(Number(v)));
export const fmtPct = (v: number | null | undefined) =>
  v == null ? "—" : `${Number(v) > 0 ? "+" : ""}${nf(2, 2).format(Number(v))} %`;
export const fmtAge = (minutes: number | null | undefined) => {
  if (minutes == null) return "—";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 60 * 48) return `${Math.round(minutes / 60)} h`;
  return `${Math.round(minutes / 1440)} d`;
};
export const fmtDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("es-ES", { timeZone: "Europe/Madrid", dateStyle: "short", timeStyle: "short" }) : "—";
export const fmtDate = (isoDate: string) => {
  const [y, m, d] = isoDate.split("-");
  return `${d}/${m}/${y}`;
};
