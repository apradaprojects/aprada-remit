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
  volume: { EUR: string; USD: string; VES: string };
  pendingToConfirm: { EUR: string; USD: string };
  vesAvailable: string;
  vesReserved: string;
  feeIncome: { EUR: string; USD: string };
  openIncidents: number;
  activeRates: Array<{ currency: string; rate: string; activatedAt: string }>;
  series: Array<{ day: string; operaciones: number }>;
}

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  const supabase = await createClient();
  const today = startOfTodayMadrid();
  const since = new Date(Date.now() - 29 * 86400000);

  const [orders, balances, incidents, rates, commissions] = await Promise.all([
    supabase
      .from("remittance_orders")
      .select("status, source_currency, send_amount, receive_amount_ves, created_at")
      .gte("created_at", since.toISOString()),
    supabase.from("bank_account_balances").select("currency, available, reserved, is_active"),
    supabase.from("incidents").select("id", { count: "exact", head: true }).in("status", ["open", "investigating"]),
    supabase.from("commercial_rates").select("source_currency, rate, activated_at").eq("status", "active"),
    supabase.from("commissions").select("currency, fee_amount"),
  ]);

  const rows = orders.data ?? [];
  const sum = (filter: (r: (typeof rows)[number]) => boolean, field: "send_amount" | "receive_amount_ves") =>
    rows.filter(filter).reduce((acc, r) => acc.plus(r[field]), new Decimal(0)).toFixed(2);
  const isToday = (r: (typeof rows)[number]) => new Date(r.created_at) >= today;
  const notCancelled = (r: (typeof rows)[number]) => !["cancelled", "payment_expired", "refunded"].includes(r.status);

  const ves = (balances.data ?? []).filter((b) => b.currency === "VES" && b.is_active);
  const fee = (c: string) =>
    (commissions.data ?? []).filter((x) => x.currency === c).reduce((a, x) => a.plus(x.fee_amount), new Decimal(0)).toFixed(2);

  const days: Record<string, number> = {};
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", timeZone: "Europe/Madrid" });
    days[d] = 0;
  }
  for (const r of rows) {
    const d = new Date(r.created_at).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", timeZone: "Europe/Madrid" });
    if (d in days) days[d] += 1;
  }

  return {
    todayCount: rows.filter(isToday).length,
    pendingCount: rows.filter((r) => PENDING.includes(r.status)).length,
    completedCount: rows.filter((r) => r.status === "completed" && isToday(r)).length,
    toPayCount: rows.filter((r) => TO_PAY.includes(r.status)).length,
    volume: {
      EUR: sum((r) => isToday(r) && notCancelled(r) && r.source_currency === "EUR", "send_amount"),
      USD: sum((r) => isToday(r) && notCancelled(r) && r.source_currency === "USD", "send_amount"),
      VES: sum((r) => isToday(r) && notCancelled(r), "receive_amount_ves"),
    },
    pendingToConfirm: {
      EUR: sum((r) => PENDING.includes(r.status) && r.source_currency === "EUR", "send_amount"),
      USD: sum((r) => PENDING.includes(r.status) && r.source_currency === "USD", "send_amount"),
    },
    vesAvailable: ves.reduce((a, b) => a.plus(b.available ?? 0), new Decimal(0)).toFixed(2),
    vesReserved: ves.reduce((a, b) => a.plus(b.reserved ?? 0), new Decimal(0)).toFixed(2),
    feeIncome: { EUR: fee("EUR"), USD: fee("USD") },
    openIncidents: incidents.count ?? 0,
    activeRates: (rates.data ?? []).map((r) => ({ currency: r.source_currency, rate: String(r.rate), activatedAt: r.activated_at })),
    series: Object.entries(days).map(([day, operaciones]) => ({ day, operaciones })),
  };
}
