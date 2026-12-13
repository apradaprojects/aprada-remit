import { describe, expect, it, vi } from "vitest";
import fixture from "../fixtures/binance-ad-list-ves-sell.json";
import { marketAlerts, rateGapAlert, DEFAULT_THRESHOLDS } from "@/modules/radar/alerts";
import { computePrice, corridorReference, type PricingRule } from "@/modules/radar/engine";
import { computeStats, metricOf, qualify, spreadPercent } from "@/modules/radar/market-data";
import { BinanceProvider, parseBinanceAdList } from "@/modules/radar/providers/binance";
import { getP2PProvider } from "@/modules/radar/providers/registry";
import { resolveRange } from "@/modules/radar/range";
import { isDue } from "@/modules/radar/runner";

const q = { asset: "USDT", fiat: "VES", tradeType: "SELL" as const };
const rule = (over: Partial<PricingRule> = {}): PricingRule => ({
  kind: "usdt_sell", marginPercent: 2, fixedMargin: 0, adjustment: 0, roundingStep: "0.01", roundingMode: "house",
  minPrice: null, maxPrice: null, ...over,
});
const price = (r: PricingRule, ref: string | number) => computePrice(r, ref).price?.toString();

describe("motor de cálculo", () => {
  it("venta: referencia 100 + 2 % = 102 (ejemplo del encargo)", () => expect(price(rule(), 100)).toBe("102"));
  it("compra y corredor restan el margen: no usan la fórmula de venta", () => {
    expect(price(rule({ kind: "usdt_buy" }), 100)).toBe("98");
    expect(price(rule({ kind: "corridor" }), 100)).toBe("98");
  });
  it("margen fijo y ajuste manual según la dirección", () => {
    expect(price(rule({ fixedMargin: 1, adjustment: "-0.5" }), 100)).toBe("102.5");
    expect(price(rule({ kind: "usdt_buy", fixedMargin: 1, adjustment: "0.5" }), 100)).toBe("97.5");
  });
  it("redondea a favor de YUYO", () => {
    expect(price(rule({ marginPercent: 0, roundingStep: "0.5" }), "100.01")).toBe("100.5");
    expect(price(rule({ kind: "usdt_buy", marginPercent: 0, roundingStep: "0.5" }), "100.99")).toBe("100.5");
    expect(price(rule({ marginPercent: 0, roundingStep: "0.5", roundingMode: "nearest" }), "100.01")).toBe("100");
  });
  it("aplica límites y avisa si el resultado es peor que el mercado", () => {
    const r = computePrice(rule({ maxPrice: 99 }), 100);
    expect(r.price?.toString()).toBe("99");
    expect(r.warnings).toEqual(["max_applied", "against_house"]);
    expect(computePrice(rule({ kind: "corridor", minPrice: 120 }), 100).warnings).toContain("against_house");
  });
  it("no devuelve precios nulos o negativos y rechaza referencias no válidas", () => {
    expect(computePrice(rule({ kind: "usdt_buy", fixedMargin: 500 }), 100).price).toBeNull();
    expect(() => computePrice(rule(), 0)).toThrow();
    expect(() => corridorReference(100, 0)).toThrow();
  });
  it("corredor: VES por unidad = venta USDT/VES ÷ compra USDT/divisa", () =>
    expect(corridorReference("1088", "0.925").toString()).toBe("1176.21621622"));
});

describe("proveedor Binance", () => {
  it("normaliza la respuesta", () => {
    const r = parseBinanceAdList(fixture, q);
    expect(r.ok && r.ads).toHaveLength(5);
    expect(r.ok && r.ads[0]).toMatchObject({ price: "1088.1", isMerchant: true, monthOrders: 4973, paymentMethods: ["Provincial", "BBVABank"] });
  });
  it("respuestas incompletas: descarta lo inválido y nunca rellena datos", () => {
    const items = fixture.data.items;
    const body = { ...fixture, data: { items: [items[0], { ...items[1], price: null }, { ...items[2], fiat: "EUR" },
      { ...items[3], advertiser: { nickName: "x" } }] } };
    const r = parseBinanceAdList(body, q);
    expect(r.ok && r.discarded).toBe(2);
    expect(r.ok && r.ads[1]).toMatchObject({ monthOrders: null, finishRate: null });
  });
  it("formato desconocido es un error", () => {
    for (const bad of [null, {}, { code: "000002", success: false }, { code: "000000", success: true, data: {} }]) {
      expect(parseBinanceAdList(bad, q).ok).toBe(false);
    }
  });
  it("errores de red, bloqueo geográfico y límites", async () => {
    const run = (f: () => Promise<Response>) => new BinanceProvider(vi.fn(f) as unknown as typeof fetch).fetchAds(q);
    expect(await run(async () => { throw new Error("ECONNRESET"); })).toMatchObject({ ok: false, retriable: true });
    expect(await run(async () => new Response("", { status: 451 }))).toMatchObject({ ok: false, retriable: false });
    expect(await run(async () => new Response("", { status: 429 }))).toMatchObject({ ok: false, retriable: true });
    expect(await run(async () => new Response("<html>", { status: 200 }))).toMatchObject({ ok: false });
  });
  it("pide 20 anuncios con los parámetros documentados y sin credenciales", async () => {
    const f = vi.fn(async (_url: URL, _init: RequestInit) => new Response(JSON.stringify(fixture)));
    await new BinanceProvider(f as unknown as typeof fetch).fetchAds({ ...q, paymentMethod: "Banesco" });
    const [url, init] = f.mock.calls[0];
    expect(url.search).toBe("?fiat=VES&asset=USDT&tradeType=SELL&limit=20&tradeMethodIdentifiers=Banesco");
    expect(Object.keys(init.headers as object)).toEqual(["accept", "user-agent"]);
  });
  it("no hay integraciones simuladas", () => expect(() => getP2PProvider("bybit")).toThrow());
});

describe("calidad y estadísticas", () => {
  const parsed = parseBinanceAdList(fixture, q);
  const ads = qualify(parsed.ok ? parsed.ads : [], { minMonthOrders: 20, minFinishRate: 0.95, minPositiveRate: 0.95, merchantsOnly: false });
  it("excluye a quien no cumple y dice por qué", () => {
    expect(ads.map((a) => a.qualified)).toEqual([true, false, true, true, false]);
    expect(ads[1].reasons).toEqual(["pocas operaciones"]);
    expect(ads[4].reasons).toEqual(["baja valoración"]);
  });
  it("sin dato de reputación no se presume", () => {
    const [a] = qualify([{ ...ads[0], finishRate: null }], { minMonthOrders: 0, minFinishRate: 0.9, minPositiveRate: 0, merchantsOnly: false });
    expect(a.reasons).toEqual(["sin dato de finalización"]);
  });
  it("en venta el mejor es el más alto; en compra, el más bajo", () => {
    expect(computeStats(ads, "SELL")).toMatchObject({ total: 5, qualified: 3, best: "1088.1", median: "1088", min: "1088", max: "1088.1" });
    expect(computeStats(ads, "BUY").best).toBe("1088");
    expect(metricOf([], "median")).toBeNull();
    expect(metricOf([1, 2, 3, 100], "average", 3)?.toString()).toBe("2");
  });
  it("diferencial", () => {
    expect(spreadPercent(102, 100)).toBe(2);
    expect(spreadPercent(null, 100)).toBeNull();
  });
});

describe("alertas, periodos y frecuencia", () => {
  const stats = { qualified: 5, median: "110", min: "100", max: "120" };
  const active = (a: ReturnType<typeof marketAlerts>) => a.filter((x) => x.active).map((x) => x.kind);
  it("fallo de conexión, sin anuncios, salto y dispersión", () => {
    const base = { label: "m", previousMedian: "100", thresholds: DEFAULT_THRESHOLDS };
    expect(active(marketAlerts({ ...base, error: "caído", stats: null }))).toEqual(["connection"]);
    expect(active(marketAlerts({ ...base, error: null, stats }))).toEqual(["price_jump", "dispersion"]);
    expect(active(marketAlerts({ ...base, error: null, stats: { qualified: 0, median: null, min: null, max: null } }))).toEqual(["no_ads"]);
  });
  it("tasa activa por encima del mercado es crítica", () => {
    const g = (activeRate: number) => rateGapAlert({ name: "r", activeRate, price: 98, reference: 100, thresholds: DEFAULT_THRESHOLDS });
    expect(g(101)).toMatchObject({ active: true, severity: "critical" });
    expect(g(90)).toMatchObject({ active: true, severity: "warning" });
    expect(g(98).active).toBe(false);
  });
  it("periodos 24h, 7d, 30d y personalizado", () => {
    const now = Date.parse("2026-12-13T12:00:00Z");
    const iso = (l: string) => `${l}:00.000Z`;
    expect(resolveRange({}, now, iso)).toMatchObject({ key: "24h", minutes: 1440, bucket: 15 });
    expect(resolveRange({ range: "30d" }, now, iso)).toMatchObject({ key: "30d", bucket: 216 });
    expect(resolveRange({ range: "custom", from: "2026-12-01", to: "2026-12-02" }, now, iso).key).toBe("custom");
    expect(resolveRange({ range: "custom", from: "2026-12-05", to: "2026-12-01" }, now, iso).key).toBe("24h");
  });
  it("respeta la frecuencia de cada mercado", () => {
    const now = Date.now();
    expect(isDue({ last_attempt_at: null, refresh_minutes: 15 }, now)).toBe(true);
    expect(isDue({ last_attempt_at: new Date(now - 5 * 60_000).toISOString(), refresh_minutes: 15 }, now)).toBe(false);
    expect(isDue({ last_attempt_at: new Date(now - 14.5 * 60_000).toISOString(), refresh_minutes: 15 }, now)).toBe(true);
  });
});
