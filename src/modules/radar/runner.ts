import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_THRESHOLDS, marketAlerts, rateGapAlert, type AlertState, type AlertThresholds } from "./alerts";
import { computePrice, corridorReference, type RuleKind } from "./engine";
import { computeStats, metricOf, qualify, sortByCompetitiveness, type Metric } from "./market-data";
import { getP2PProvider } from "./providers/registry";
import type { P2PProvider, TradeType } from "./types";

const TIMEOUT_MS = 10_000;
const PAUSE_MS = 300; // Binance no publica sus límites: consultas en serie y espaciadas

export interface MarketRow {
  id: number; platform: string; asset: string; fiat: string; trade_type: TradeType; payment_method: string | null;
  min_month_orders: number; min_finish_rate: number; min_positive_rate: number; merchants_only: boolean;
  refresh_minutes: number; stale_after_minutes: number; is_enabled: boolean;
  last_attempt_at: string | null; last_success_at: string | null; last_error: string | null;
}

interface RuleRow {
  id: string; name: string; kind: RuleKind; market_id: number; source_market_id: number | null; metric: Metric; top_n: number;
  margin_percent: string; fixed_margin: string; adjustment: string; rounding_step: string; rounding_mode: "house" | "nearest";
  min_price: string | null; max_price: string | null; mode: "automatic" | "semiautomatic" | "manual"; manual_price: string | null;
}

export const marketLabel = (m: Pick<MarketRow, "asset" | "fiat" | "trade_type" | "payment_method">) =>
  `${m.asset}/${m.fiat} ${m.trade_type === "BUY" ? "compra" : "venta"}${m.payment_method ? ` (${m.payment_method})` : ""}`;

export function isDue(m: Pick<MarketRow, "last_attempt_at" | "refresh_minutes">, now = Date.now()): boolean {
  // 1 min de tolerancia: el cron no se ejecuta al segundo
  return !m.last_attempt_at || now - new Date(m.last_attempt_at).getTime() >= (m.refresh_minutes - 1) * 60_000;
}

function must<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export type RadarRunResult = { market: string; ok: boolean; ads?: number; error?: string };

export async function runRadar(
  db: SupabaseClient,
  opts: { force?: boolean; provider?: (platform: string) => P2PProvider; pauseMs?: number } = {},
): Promise<RadarRunResult[]> {
  const providerFor = opts.provider ?? getP2PProvider;
  const markets = must(await db.from("radar_markets").select("*").eq("is_enabled", true).order("id")) as MarketRow[];
  const setting = must(await db.from("platform_settings").select("value").eq("key", "radar_alerts").maybeSingle()) as { value: Partial<AlertThresholds> } | null;
  const thresholds = { ...DEFAULT_THRESHOLDS, ...setting?.value };
  const results: RadarRunResult[] = [];
  const updated = new Set<number>();

  const raise = async (a: AlertState, marketId: number | null, ruleId: string | null) => {
    must(await db.rpc("system_radar_alert", {
      p_kind: a.kind, p_market_id: marketId, p_rule_id: ruleId, p_active: a.active, p_severity: a.severity, p_message: a.message,
    }));
  };

  for (const m of markets.filter((x) => opts.force || isDue(x))) {
    if (results.length) await new Promise((r) => setTimeout(r, opts.pauseMs ?? PAUSE_MS));
    const label = marketLabel(m);
    const previous = must(await db.from("radar_snapshots").select("median_price, fetched_at").eq("market_id", m.id)
      .eq("outcome", "ok").order("fetched_at", { ascending: false }).limit(1).maybeSingle()) as { median_price: string | null; fetched_at: string } | null;
    const res = await providerFor(m.platform)
      .fetchAds({ asset: m.asset, fiat: m.fiat, tradeType: m.trade_type, paymentMethod: m.payment_method }, AbortSignal.timeout(TIMEOUT_MS))
      .catch((e: Error) => ({ ok: false as const, error: `Fallo del proveedor: ${e.message}`, retriable: true }));

    const ads = res.ok
      ? qualify(res.ads, {
          minMonthOrders: m.min_month_orders, minFinishRate: Number(m.min_finish_rate),
          minPositiveRate: Number(m.min_positive_rate), merchantsOnly: m.merchants_only,
        })
      : [];
    const stats = res.ok ? computeStats(ads, m.trade_type) : null;
    must(await db.rpc("system_radar_record", {
      p_market_id: m.id, p_ok: res.ok, p_stats: stats,
      p_ads: ads.map((a) => ({
        ad_no: a.adNo, advertiser: a.advertiser, is_merchant: a.isMerchant, price: a.price, available: a.available,
        min_amount: a.minAmount, max_amount: a.maxAmount, payment_methods: a.paymentMethods, month_orders: a.monthOrders,
        finish_rate: a.finishRate, positive_rate: a.positiveRate, qualified: a.qualified, reasons: a.reasons,
      })),
      p_error: res.ok ? null : res.error,
    }));
    // Una variación solo es "brusca" si la consulta anterior es reciente
    const recent = previous && Date.now() - new Date(previous.fetched_at).getTime() <= m.stale_after_minutes * 60_000;
    for (const a of marketAlerts({
      label, error: res.ok ? null : res.error, stats, previousMedian: recent ? previous.median_price : null, thresholds,
    })) await raise(a, m.id, null);
    if (res.ok) updated.add(m.id);
    results.push({ market: label, ok: res.ok, ads: stats?.qualified, error: res.ok ? undefined : res.error });
  }

  // Datos antiguos (también de mercados que no tocaba consultar)
  const after = must(await db.from("radar_markets").select("*").eq("is_enabled", true)) as MarketRow[];
  for (const m of after) {
    const stale = !m.last_success_at || Date.now() - new Date(m.last_success_at).getTime() > m.stale_after_minutes * 60_000;
    await raise({ kind: "stale", active: stale && Boolean(m.last_success_at), severity: "critical", message: `${marketLabel(m)}: sin datos recientes` }, m.id, null);
  }

  // Reglas cuyos mercados acaban de actualizarse
  const rules = must(await db.from("radar_rules").select("*").eq("is_enabled", true)) as RuleRow[];
  const byId = new Map(after.map((m) => [m.id, m]));
  for (const rule of rules) {
    const ids = [rule.market_id, rule.source_market_id].filter((x): x is number => x !== null);
    if (!ids.some((id) => updated.has(id))) continue;
    const sides: { reference: string; at: string }[] = [];
    for (const id of ids) {
      const m = byId.get(id);
      if (!m) break;
      const snap = must(await db.from("radar_snapshots").select("id, fetched_at").eq("market_id", id).eq("outcome", "ok")
        .order("fetched_at", { ascending: false }).limit(1).maybeSingle()) as { id: number; fetched_at: string } | null;
      // Nunca se calcula con datos antiguos
      if (!snap || Date.now() - new Date(snap.fetched_at).getTime() > m.stale_after_minutes * 60_000) break;
      const ads = must(await db.from("radar_ads").select("price").eq("snapshot_id", snap.id).eq("qualified", true)) as { price: string | number }[];
      const sorted = sortByCompetitiveness(ads.map((a) => ({ price: String(a.price) })), m.trade_type);
      const value = metricOf(sorted.map((a) => a.price), rule.metric, rule.top_n);
      if (!value) break;
      sides.push({ reference: value.toString(), at: snap.fetched_at });
    }
    if (sides.length !== ids.length) continue;

    const reference = rule.kind === "corridor" ? corridorReference(sides[0].reference, sides[1].reference).toString() : sides[0].reference;
    const calc = computePrice({
      kind: rule.kind, marginPercent: rule.margin_percent, fixedMargin: rule.fixed_margin, adjustment: rule.adjustment,
      roundingStep: rule.rounding_step, roundingMode: rule.rounding_mode, minPrice: rule.min_price, maxPrice: rule.max_price,
    }, reference);
    // En modo manual no se calcula: se propone el precio escrito por el administrador
    const price = rule.mode === "manual" ? rule.manual_price : (calc.price?.toString() ?? null);
    const at = sides.map((s) => s.at).sort()[0];
    must(await db.rpc("system_radar_rule_result", {
      p_rule_id: rule.id, p_reference: reference, p_price: price, p_reference_at: at,
      p_detail: { sides: sides.map((s) => s.reference), warnings: rule.mode === "manual" ? [] : calc.warnings },
    }));
    if (rule.kind === "corridor") {
      const point = must(await db.from("radar_rule_points").select("active_rate").eq("rule_id", rule.id)
        .order("at", { ascending: false }).limit(1).maybeSingle()) as { active_rate: string | null } | null;
      await raise(rateGapAlert({ name: rule.name, activeRate: point?.active_rate ?? null, price, reference, thresholds }), null, rule.id);
    }
  }
  return results;
}
