import "server-only";
import Decimal from "decimal.js";
import { createClient } from "@/lib/supabase/server";

const PENDING = ["pending_payment", "proof_uploaded", "payment_under_review", "payment_not_found", "under_review"];
const TO_PAY = ["funds_confirmed", "pending_payout"];

function startOfTodayMadrid(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now); // YYYY-MM-DD
  // Medianoche local de Madrid expresada en UTC (tiene en cuenta horario de verano)
  const guess = new Date(`${parts}T00:00:00Z`);
  const offsetMin = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", timeZoneName: "shortOffset" })
      .formatToParts(guess)
      .find((p) => p.type === "timeZoneName")
      ?.value.replace("GMT", "") || 0,
  ) * 60;
  return new Date(guess.getTime() - offsetMin * 60000);
}

export interface DashboardMetrics {
  todayCount: number;
  pendingCount: number;
  completedCount: number;
  toPayCount: number;
  volume: { EUR: string; USD: string; CAD: string; VES: string; USDT: string };
  pendingToConfirm: { EUR: string; USD: string; CAD: string };
  vesAvailable: string;
  vesReserved: string;
  usdtAvailable: string;
  usdtReserved: string;
  feeIncome: { EUR: string; USD: string; CAD: string };
  fxMargin: { EUR: string; USD: string; CAD: string };
  openIncidents: number;
  activeRates: Array<{ currency: string; payout: string; rate: string; activatedAt: string }>;
  series: SeriesPoint[];
}

export type Bucket = "day" | "week" | "month";
export interface SeriesPoint {
  day: string;
  operaciones: number;
  completadas: number;
  volumenEUR: number;
  volumenUSD: number;
  EUR: { comision: number; margen: number };
  USD: { comision: number; margen: number };
}

const PERIODS: Record<Bucket, number> = { day: 30, week: 12, month: 12 };

function bucketLabel(iso: string, bucket: Bucket): string {
  const d = new Date(`${iso}T12:00:00Z`);
  if (bucket === "month") return d.toLocaleDateString("es-ES", { month: "short", year: "2-digit", timeZone: "UTC" });
  const dm = d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
  return bucket === "week" ? `sem. ${dm}` : dm;
}

export async function getDashboardMetrics(bucket: Bucket = "day"): Promise<DashboardMetrics> {
  const supabase = await createClient();
  const today = startOfTodayMadrid();
  const since = new Date(Date.now() - 29 * 86400000);

  const [orders, balances, incidents, rates, commissions, series] = await Promise.all([
    supabase
      .from("remittance_orders")
      .select("status, source_currency, payout_currency, send_amount, receive_amount, created_at")
      .gte("created_at", since.toISOString()),
    supabase.from("bank_account_balances").select("currency, available, reserved, is_active"),
    supabase.from("incidents").select("id", { count: "exact", head: true }).in("status", ["open", "investigating"]),
    supabase.from("commercial_rates").select("source_currency, payout_currency, rate, activated_at").eq("status", "active"),
    supabase.from("commissions").select("currency, fee_amount, fx_margin_amount"),
    supabase.rpc("admin_dashboard_series", { p_bucket: bucket, p_periods: PERIODS[bucket] }),
  ]);

  const rows = orders.data ?? [];
  const sum = (filter: (r: (typeof rows)[number]) => boolean, field: "send_amount" | "receive_amount") =>
    rows.filter(filter).reduce((acc, r) => acc.plus(r[field]), new Decimal(0)).toFixed(2);
  const isToday = (r: (typeof rows)[number]) => new Date(r.created_at) >= today;
  const notCancelled = (r: (typeof rows)[number]) => !["cancelled", "payment_expired", "refunded"].includes(r.status);

  const ves = (balances.data ?? []).filter((b) => b.currency === "VES" && b.is_active);
  const usdt = (balances.data ?? []).filter((b) => b.currency === "USDT" && b.is_active);
  const fee = (c: string, k: "fee_amount" | "fx_margin_amount" = "fee_amount") =>
    (commissions.data ?? []).filter((x) => x.currency === c).reduce((a, x) => a.plus(x[k]), new Decimal(0)).toFixed(2);

  type Row = { bucket: string; orders: number; completed: number; volume_eur: string; volume_usd: string; fee_eur: string; fee_usd: string; margin_eur: string; margin_usd: string };
  const points: SeriesPoint[] = ((series.data ?? []) as Row[]).map((r) => ({
    day: bucketLabel(r.bucket, bucket),
    operaciones: r.orders,
    completadas: r.completed,
    volumenEUR: Number(r.volume_eur),
    volumenUSD: Number(r.volume_usd),
    EUR: { comision: Number(r.fee_eur), margen: Number(r.margin_eur) },
    USD: { comision: Number(r.fee_usd), margen: Number(r.margin_usd) },
  }));

  return {
    todayCount: rows.filter(isToday).length,
    pendingCount: rows.filter((r) => PENDING.includes(r.status)).length,
    completedCount: rows.filter((r) => r.status === "completed" && isToday(r)).length,
    toPayCount: rows.filter((r) => TO_PAY.includes(r.status)).length,
    volume: {
      EUR: sum((r) => isToday(r) && notCancelled(r) && r.source_currency === "EUR", "send_amount"),
      USD: sum((r) => isToday(r) && notCancelled(r) && r.source_currency === "USD", "send_amount"),
      CAD: sum((r) => isToday(r) && notCancelled(r) && r.source_currency === "CAD", "send_amount"),
      VES: sum((r) => isToday(r) && notCancelled(r) && r.payout_currency === "VES", "receive_amount"),
      USDT: sum((r) => isToday(r) && notCancelled(r) && r.payout_currency === "USDT", "receive_amount"),
    },
    pendingToConfirm: {
      EUR: sum((r) => PENDING.includes(r.status) && r.source_currency === "EUR", "send_amount"),
      USD: sum((r) => PENDING.includes(r.status) && r.source_currency === "USD", "send_amount"),
      CAD: sum((r) => PENDING.includes(r.status) && r.source_currency === "CAD", "send_amount"),
    },
    vesAvailable: ves.reduce((a, b) => a.plus(b.available ?? 0), new Decimal(0)).toFixed(2),
    vesReserved: ves.reduce((a, b) => a.plus(b.reserved ?? 0), new Decimal(0)).toFixed(2),
    usdtAvailable: usdt.reduce((a, b) => a.plus(b.available ?? 0), new Decimal(0)).toFixed(2),
    usdtReserved: usdt.reduce((a, b) => a.plus(b.reserved ?? 0), new Decimal(0)).toFixed(2),
    feeIncome: { EUR: fee("EUR"), USD: fee("USD"), CAD: fee("CAD") },
    fxMargin: { EUR: fee("EUR", "fx_margin_amount"), USD: fee("USD", "fx_margin_amount"), CAD: fee("CAD", "fx_margin_amount") },
    openIncidents: incidents.count ?? 0,
    activeRates: (rates.data ?? []).map((r) => ({ currency: r.source_currency, payout: r.payout_currency, rate: String(r.rate), activatedAt: r.activated_at })),
    series: points,
  };
}
