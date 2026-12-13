/** Modelo normalizado: todo proveedor P2P entrega anuncios con esta forma. Los decimales van como texto. */
export type TradeType = "BUY" | "SELL"; // BUY: el usuario compra cripto pagando fiat

export interface P2PQuery {
  asset: string;
  fiat: string;
  tradeType: TradeType;
  paymentMethod?: string | null;
}

export interface P2PAd {
  adNo: string;
  advertiser: string;
  isMerchant: boolean;
  price: string;
  available: string;
  minAmount: string;
  maxAmount: string;
  paymentMethods: string[];
  /** null = la plataforma no lo informa: nunca se inventa */
  monthOrders: number | null;
  finishRate: number | null;
  positiveRate: number | null;
}

export type P2PFetchResult =
  | { ok: true; ads: P2PAd[]; discarded: number }
  | { ok: false; error: string; retriable: boolean };

export interface P2PProvider {
  readonly id: string;
  readonly label: string;
  fetchAds(query: P2PQuery, signal?: AbortSignal): Promise<P2PFetchResult>;
}
