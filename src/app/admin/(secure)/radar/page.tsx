import Link from "next/link";
import { ArrowLeftRight, Clock, Database, ListChecks, Scale, Settings, TrendingDown, TrendingUp } from "lucide-react";
import { KpiCard } from "@/components/admin/kpi-card";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid, madridLocalToIso, serverNowMs } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { WARNING_LABEL, type PriceWarning } from "@/modules/radar/engine";
import { sortByCompetitiveness, spreadPercent } from "@/modules/radar/market-data";
import { resolveRange } from "@/modules/radar/range";
import type { MarketRow } from "@/modules/radar/runner";
import { fmtPct, fmtRate } from "@/modules/reports/summary";
import { ackAlertAction } from "./actions";
import { AdsTable, type AdRow } from "./ads-table";
import { RadarChart } from "./charts";
import { ProposalDecision, RefreshButton } from "./forms";

export const metadata = { title: "Radar P2P" };

type Snapshot = { id: number; market_id: number; fetched_at: string; ads_total: number; ads_qualified: number; best_price: string | null; median_price: string | null };
type Proposal = {
  id: string; price: string; reference_price: string; reference_at: string; status: string; created_at: string; decided_at: string | null;
  decision_note: string | null; detail: { warnings?: PriceWarning[] };
  radar_rules: { name: string; kind: string; mode: string; source_market_id: number | null };
};
const MODE = { automatic: "Automática", semiautomatic: "Semiautomática", manual: "Manual" } as Record<string, string>;
const STATUS = { current: "Vigente", pending: "Pendiente de aprobación", approved: "Aprobada", rejected: "Rechazada" } as Record<string, string>;

export default async function RadarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const access = await requireStaff("radar.read");
  const params = await searchParams;
  const supabase = await createClient();
  const now = serverNowMs();

  const [marketsRes, alertsRes, rulesRes, proposalsRes, feesRes] = await Promise.all([
    supabase.from("radar_markets").select("*").eq("is_enabled", true).order("id"),
    supabase.from("radar_alerts").select("id, severity, message, created_at, acked_at").is("resolved_at", null).order("created_at", { ascending: false }).limit(30),
    supabase.from("radar_rules").select("id, name, kind, source_market_id").eq("is_enabled", true).order("name"),
    supabase.from("radar_proposals")
      .select("id, price, reference_price, reference_at, status, created_at, decided_at, decision_note, detail, radar_rules(name, kind, mode, source_market_id)")
      .neq("status", "superseded").order("created_at", { ascending: false }).limit(20),
    supabase.from("fees").select("id, name, source_currency, payout_currency").eq("payout_currency", "VES").order("created_at", { ascending: false }),
  ]);
  const markets = (marketsRes.data ?? []) as MarketRow[];
  const rules = rulesRes.data ?? [];
  const proposals = (proposalsRes.data ?? []) as unknown as Proposal[];
  const fees = feesRes.data ?? [];
  const alerts = alertsRes.data ?? [];

  // Vista: una moneda (y método de pago) con sus lados de compra y venta
  const viewKey = (m: MarketRow) => `${m.fiat}${m.payment_method ? `:${m.payment_method}` : ""}`;
  const views = [...new Set(markets.map(viewKey))].sort((a, b) => Number(!a.startsWith("VES")) - Number(!b.startsWith("VES")));
  const view = views.includes(params.m ?? "") ? params.m! : (views[0] ?? "");
  const inView = markets.filter((m) => viewKey(m) === view);
  const buy = inView.find((m) => m.trade_type === "BUY");
  const sell = inView.find((m) => m.trade_type === "SELL");
  const fiat = inView[0]?.fiat ?? "";

  const latest = new Map<number, Snapshot>();
  await Promise.all(inView.map(async (m) => {
    const { data } = await supabase.from("radar_snapshots").select("id, market_id, fetched_at, ads_total, ads_qualified, best_price, median_price")
      .eq("market_id", m.id).eq("outcome", "ok").order("fetched_at", { ascending: false }).limit(1).maybeSingle();
    if (data) latest.set(m.id, data as Snapshot);
  }));
  const isFresh = (m?: MarketRow) => {
    const s = m && latest.get(m.id);
    return Boolean(m && s && now - new Date(s.fetched_at).getTime() <= m.stale_after_minutes * 60_000);
  };
  // Un dato antiguo nunca se presenta como cotización actual
  const current = (m: MarketRow | undefined, field: "best_price" | "median_price") => (isFresh(m) ? (latest.get(m!.id)![field] ?? null) : null);
  const bestBuy = current(buy, "best_price");
  const bestSell = current(sell, "best_price");
  const medians = [current(buy, "median_price"), current(sell, "median_price")].filter((v): v is string => v !== null).map(Number);
  const average = medians.length ? medians.reduce((a, b) => a + b, 0) / medians.length : null;
  const freshMarkets = inView.filter(isFresh);
  const adsCount = freshMarkets.reduce((a, m) => a + latest.get(m.id)!.ads_qualified, 0);
  const adsTotal = freshMarkets.reduce((a, m) => a + latest.get(m.id)!.ads_total, 0);
  const lastUpdate = [...latest.values()].map((s) => s.fetched_at).sort().at(-1);
  const price = (v: string | number | null) => (v === null ? "Sin dato actual" : `${fmtRate(Number(v))} ${fiat}`);
  const spread = spreadPercent(bestBuy, bestSell);

  // Anuncios de la última consulta vigente de cada lado
  const adRows: AdRow[] = [];
  for (const m of freshMarkets) {
    const snap = latest.get(m.id)!;
    const { data } = await supabase.from("radar_ads").select("*").eq("snapshot_id", snap.id);
    const sorted = sortByCompetitiveness((data ?? []).map((a) => ({ ...a, price: String(a.price) })), m.trade_type);
    const bestKey = sorted.find((a) => a.qualified)?.id;
    for (const a of sorted) {
      adRows.push({
        key: String(a.id), side: m.trade_type, advertiser: a.advertiser, merchant: a.is_merchant, price: Number(a.price),
        available: Number(a.available), min: Number(a.min_amount), max: Number(a.max_amount), methods: a.payment_methods,
        orders: a.month_orders, finish: a.finish_rate === null ? null : Number(a.finish_rate), qualified: a.qualified,
        reasons: a.reasons, best: a.id === bestKey, fetchedAt: formatMadrid(snap.fetched_at), fiat: m.fiat,
      });
    }
  }

  // Historial
  const range = resolveRange(params, now, madridLocalToIso);
  const label = (iso: string) => formatMadrid(iso, range.minutes > 1440
    ? { day: "2-digit", month: "2-digit" } : { hour: "2-digit", minute: "2-digit" });
  const { data: historyData } = inView.length
    ? await supabase.rpc("admin_radar_history", { p_market_ids: inView.map((m) => m.id), p_from: range.from, p_to: range.to, p_bucket_minutes: range.bucket })
    : { data: [] };
  const history = (historyData ?? []) as { market_id: number; bucket: string; best: string }[];
  const points = new Map<string, { t: string; buy: number | null; sell: number | null; spread: number | null }>();
  for (const h of history) {
    const p = points.get(h.bucket) ?? { t: label(h.bucket), buy: null, sell: null, spread: null };
    p[h.market_id === buy?.id ? "buy" : "sell"] = Number(h.best);
    p.spread = spreadPercent(p.buy, p.sell);
    points.set(h.bucket, p);
  }
  const series = [...points.values()];
  const variation = (key: "buy" | "sell") => {
    const v = series.map((p) => p[key]).filter((x): x is number => x !== null);
    return v.length > 1 ? (v.at(-1)! / v[0] - 1) * 100 : null;
  };

  // Comparación Binance vs YUYO (corredores)
  const corridors = rules.filter((r) => r.kind === "corridor");
  const rule = corridors.find((r) => r.id === params.rule) ?? corridors[0];
  const { data: ruleData } = rule
    ? await supabase.rpc("admin_radar_rule_history", { p_rule_id: rule.id, p_from: range.from, p_to: range.to, p_bucket_minutes: range.bucket })
    : { data: [] };
  const comparison = ((ruleData ?? []) as { bucket: string; reference: string; price: string | null; active_rate: string | null }[]).map((r) => ({
    t: label(r.bucket), reference: Number(r.reference), price: r.price === null ? null : Number(r.price),
    active: r.active_rate === null ? null : Number(r.active_rate),
  }));

  const query = (patch: Record<string, string>) => `/admin/radar?${new URLSearchParams({
    m: view, range: range.key, ...(range.key === "custom" ? { from: params.from ?? "", to: params.to ?? "" } : {}), ...patch,
  })}`;
  const canDecide = can(access, "rates.manage");

  return (
    <>
      <PageHeader title="Radar P2P" description="Referencias del mercado P2P para decidir las tasas YUYO. No ejecuta operaciones ni publica tasas."
        actions={
          <div className="flex flex-wrap items-start gap-2">
            {can(access, "radar.manage") && <Button asChild variant="secondary"><Link href="/admin/radar/config"><Settings />Configurar</Link></Button>}
            {can(access, "radar.manage") && <RefreshButton />}
          </div>
        } />

      {marketsRes.error && <Alert variant="destructive" className="mb-6"><AlertDescription>No se pudo cargar Radar P2P.</AlertDescription></Alert>}
      {inView.some((m) => !isFresh(m)) && (
        <Alert variant="destructive" className="mb-6">
          <Clock />
          <AlertTitle>Hay datos sin actualizar</AlertTitle>
          <AlertDescription>
            {inView.filter((m) => !isFresh(m)).map((m) => `${m.trade_type === "BUY" ? "Compra" : "Venta"}: ${m.last_error ?? "sin consulta reciente"}${m.last_success_at ? ` (último dato ${formatMadrid(m.last_success_at)})` : ""}`).join(" · ")}
          </AlertDescription>
        </Alert>
      )}

      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Mercado">
        {views.map((v) => (
          <Button key={v} asChild size="sm" variant={v === view ? "default" : "secondary"}>
            <Link href={query({ m: v })}>USDT / {v.replace(":", " · ")}</Link>
          </Button>
        ))}
      </nav>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="radar-cards">
        <KpiCard label="Mejor precio de compra USDT" value={buy ? price(bestBuy) : "No configurado"} icon={TrendingDown} />
        <KpiCard label="Mejor precio de venta USDT" value={sell ? price(bestSell) : "No configurado"} icon={TrendingUp} />
        <KpiCard label="Precio medio del mercado" value={price(average)} icon={Scale} hint="Media de las medianas de compra y venta" />
        <KpiCard label="Diferencial compra / venta" value={spread === null ? "—" : fmtPct(spread)} icon={ArrowLeftRight} />
        <KpiCard label="Anuncios que cumplen criterios" value={freshMarkets.length ? String(adsCount) : "—"} icon={ListChecks} hint={freshMarkets.length ? `de ${adsTotal} consultados (máx. 20 por lado)` : undefined} />
        <KpiCard label="Última actualización" value={lastUpdate ? formatMadrid(lastUpdate) : "Nunca"} icon={Clock} />
        <KpiCard label="Fuente" value="Binance P2P" icon={Database} hint="Consulta pública sin clave" />
        <KpiCard label="Alertas abiertas" value={String(alerts.length)} tone={alerts.length ? "warning" : "default"} />
      </div>

      {alerts.length > 0 && (
        <Card className="mb-6" data-testid="radar-alerts">
          <CardHeader><CardTitle>Alertas</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {alerts.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-2">
                <Badge variant={a.severity === "critical" ? "destructive" : "warning"}>{a.severity === "critical" ? "Crítica" : "Aviso"}</Badge>
                <span className="flex-1">{a.message} <span className="text-xs text-muted-foreground">desde {formatMadrid(a.created_at)}</span></span>
                {a.acked_at ? <span className="text-xs text-muted-foreground">Revisada</span> : can(access, "radar.manage") && (
                  <form action={ackAlertAction}><input type="hidden" name="id" value={a.id} /><Button size="sm" variant="secondary">Marcar revisada</Button></form>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card className="mb-6 py-0" data-testid="radar-proposals">
        <CardHeader className="pt-4">
          <CardTitle>Propuestas de precio</CardTitle>
          <CardDescription>Aprobar un corredor crea un borrador en Tasas YUYO; sigue haciendo falta activarlo allí.</CardDescription>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Regla</TableHead><TableHead className="text-right">Referencia</TableHead><TableHead className="text-right">Precio propuesto</TableHead>
              <TableHead>Dato de mercado</TableHead><TableHead>Estado</TableHead><TableHead>Decisión</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {proposals.map((p) => {
              const open = p.status === "current" || p.status === "pending";
              const src = markets.find((m) => m.id === p.radar_rules.source_market_id)?.fiat;
              return (
                <TableRow key={p.id}>
                  <TableCell>
                    <span className="font-medium">{p.radar_rules.name}</span>
                    <div className="text-xs text-muted-foreground">{MODE[p.radar_rules.mode]}</div>
                    {p.detail.warnings?.map((w) => <div key={w} className="text-xs text-destructive">{WARNING_LABEL[w]}</div>)}
                  </TableCell>
                  <TableCell className="tabular text-right">{fmtRate(Number(p.reference_price))}</TableCell>
                  <TableCell className="tabular text-right font-medium">{fmtRate(Number(p.price))}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{formatMadrid(p.reference_at)}</TableCell>
                  <TableCell><Badge variant={p.status === "approved" ? "success" : p.status === "rejected" ? "destructive" : "warning"}>{STATUS[p.status]}</Badge></TableCell>
                  <TableCell>
                    {open && canDecide
                      ? <ProposalDecision id={p.id} corridor={p.radar_rules.kind === "corridor"} fees={fees.filter((f) => f.source_currency === src)} />
                      : <span className="text-xs text-muted-foreground">{p.decided_at ? `${formatMadrid(p.decided_at)}${p.decision_note ? ` · ${p.decision_note}` : ""}` : "—"}</span>}
                  </TableCell>
                </TableRow>
              );
            })}
            {proposals.length === 0 && (
              <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">
                {rules.length ? "Aún no hay propuestas: actualiza el radar." : "No hay reglas de cálculo. Créalas en Configurar."}
              </TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      <Card className="mb-6">
        <CardHeader className="gap-3">
          <CardTitle>Evolución de USDT / {view.replace(":", " · ")}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            {[["24h", "24 horas"], ["7d", "7 días"], ["30d", "30 días"]].map(([k, text]) => (
              <Button key={k} asChild size="sm" variant={range.key === k ? "default" : "secondary"}><Link href={query({ range: k })}>{text}</Link></Button>
            ))}
            <form action="/admin/radar" className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="m" value={view} /><input type="hidden" name="range" value="custom" />
              <Input type="date" name="from" aria-label="Desde" defaultValue={params.from ?? ""} required className="w-40" />
              <Input type="date" name="to" aria-label="Hasta" defaultValue={params.to ?? ""} required className="w-40" />
              <Button size="sm" variant={range.key === "custom" ? "default" : "secondary"}>Ver</Button>
            </form>
          </div>
          <CardDescription>Variación en el periodo · compra {fmtPct(variation("buy"))} · venta {fmtPct(variation("sell"))}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {series.length === 0 ? <p className="text-sm text-muted-foreground">Sin datos en este periodo.</p> : (
            <>
              <RadarChart testId="radar-price-chart" data={series} series={[
                { key: "buy", name: "Mejor compra", color: "var(--chart-1)" }, { key: "sell", name: "Mejor venta", color: "var(--chart-2)" }]} />
              {buy && sell && <RadarChart testId="radar-spread-chart" data={series} unit=" %" series={[{ key: "spread", name: "Diferencial", color: "var(--chart-1)" }]} />}
            </>
          )}
        </CardContent>
      </Card>

      {rule && (
        <Card className="mb-6">
          <CardHeader className="gap-3">
            <CardTitle>Binance frente a YUYO</CardTitle>
            <div className="flex flex-wrap gap-2">
              {corridors.map((r) => <Button key={r.id} asChild size="sm" variant={r.id === rule.id ? "default" : "secondary"}><Link href={query({ rule: r.id })}>{r.name}</Link></Button>)}
            </div>
          </CardHeader>
          <CardContent>
            {comparison.length === 0 ? <p className="text-sm text-muted-foreground">Sin datos en este periodo.</p> : (
              <RadarChart testId="radar-compare-chart" data={comparison} series={[
                { key: "reference", name: "Referencia Binance", color: "var(--chart-2)" },
                { key: "price", name: "Precio propuesto", color: "var(--chart-3)" },
                { key: "active", name: "Tasa YUYO activa", color: "var(--chart-1)" }]} />
            )}
          </CardContent>
        </Card>
      )}

      <Card className="py-0">
        <CardHeader className="pt-4">
          <CardTitle>Anuncios</CardTitle>
          <CardDescription>La reputación que se muestra es la que informa Binance; no garantiza la seguridad de una operación.</CardDescription>
        </CardHeader>
        <AdsTable key={view} rows={adRows} />
      </Card>
    </>
  );
}
