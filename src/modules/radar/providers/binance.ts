import type { P2PAd, P2PFetchResult, P2PProvider, P2PQuery } from "../types";

/**
 * Binance P2P · consultas públicas sin clave publicadas por Binance en su Skills Hub
 * (skills/binance/p2p/SKILL.md, "Public Queries"). Máximo 20 anuncios y un método de pago
 * por petición. No figuran en la referencia REST de developers.binance.com y no tienen
 * SLA: cualquier cambio de formato se registra como error, nunca se suple.
 * No se usa VPN ni proxy: si Binance rechaza el servidor, la consulta falla y se avisa.
 */
export const BINANCE_AD_LIST_URL = "https://www.binance.com/bapi/c2c/v1/public/c2c/agent/ad-list";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const rate = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && n <= 1 ? n : null;
};

function parseAd(item: unknown, q: P2PQuery): P2PAd | null {
  const i = item as Record<string, unknown> | null;
  const adv = i?.advertiser as Record<string, unknown> | undefined;
  if (!i || !adv || i.fiat !== q.fiat || i.asset !== q.asset) return null;
  const price = num(i.price);
  const available = num(i.tradableAmount);
  const min = num(i.minTransAmount);
  const max = num(i.maxTransAmount);
  if (!price || available === null || min === null || max === null) return null;
  if (typeof i.adNo !== "string" || typeof adv.nickName !== "string") return null;
  return {
    adNo: i.adNo,
    advertiser: adv.nickName.slice(0, 80),
    isMerchant: adv.userType === "merchant",
    price: String(price),
    available: String(available),
    minAmount: String(min),
    maxAmount: String(max),
    paymentMethods: Array.isArray(i.tradeMethods) ? i.tradeMethods.filter((m): m is string => typeof m === "string") : [],
    monthOrders: num(adv.monthOrderCount),
    finishRate: rate(adv.monthFinishRate),
    positiveRate: rate(adv.positiveRate),
  };
}

export function parseBinanceAdList(body: unknown, q: P2PQuery): P2PFetchResult {
  const b = body as { code?: unknown; success?: unknown; data?: { items?: unknown } } | null;
  if (b?.code !== "000000" || b.success !== true || !Array.isArray(b.data?.items)) {
    return { ok: false, error: "Respuesta de Binance con formato inesperado", retriable: false };
  }
  const items = b.data.items as unknown[];
  const ads = items.map((i) => parseAd(i, q)).filter((a): a is P2PAd => a !== null);
  if (items.length > 0 && ads.length === 0) {
    return { ok: false, error: "Ningún anuncio de Binance tiene los campos esperados", retriable: false };
  }
  return { ok: true, ads, discarded: items.length - ads.length };
}

export class BinanceProvider implements P2PProvider {
  readonly id = "binance";
  readonly label = "Binance P2P";
  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async fetchAds(q: P2PQuery, signal?: AbortSignal): Promise<P2PFetchResult> {
    const url = new URL(BINANCE_AD_LIST_URL);
    url.searchParams.set("fiat", q.fiat);
    url.searchParams.set("asset", q.asset);
    url.searchParams.set("tradeType", q.tradeType);
    url.searchParams.set("limit", "20");
    if (q.paymentMethod) url.searchParams.set("tradeMethodIdentifiers", q.paymentMethod);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        signal,
        cache: "no-store",
        headers: { accept: "application/json", "user-agent": "yuyo-radar/1.0" },
      });
    } catch (e) {
      return { ok: false, error: `Sin conexión con Binance: ${(e as Error).message}`.slice(0, 300), retriable: true };
    }
    if (res.status === 403 || res.status === 451) {
      return { ok: false, error: `Binance rechaza el acceso desde este servidor (HTTP ${res.status})`, retriable: false };
    }
    if (res.status === 429 || res.status === 418) {
      return { ok: false, error: `Límite de consultas de Binance alcanzado (HTTP ${res.status})`, retriable: true };
    }
    if (!res.ok) return { ok: false, error: `Binance respondió HTTP ${res.status}`, retriable: res.status >= 500 };
    return parseBinanceAdList(await res.json().catch(() => null), q);
  }
}
