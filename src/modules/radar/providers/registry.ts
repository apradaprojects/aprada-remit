import type { P2PProvider } from "../types";
import { BinanceProvider } from "./binance";

/**
 * Solo plataformas realmente integradas. Para añadir Bybit u OKX: implementar P2PProvider,
 * registrarlo aquí y ampliar el CHECK de radar_markets.platform. No hay integraciones simuladas.
 */
export function getP2PProvider(platform: string): P2PProvider {
  if (platform === "binance") return new BinanceProvider();
  throw new Error(`Plataforma P2P no integrada: ${platform}`);
}
