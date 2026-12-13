import { EcbFxAdapter } from "./ecb";
import { ManualFxAdapter } from "./manual";
import { YadioCadFxAdapter } from "./yadio";
import type { FxSourceAdapter } from "./types";

/**
 * Registro de adaptadores por adapter_key (columna de exchange_sources).
 *
 * Verificación de la Fase 5 (diciembre de 2026):
 *  - ecb: API oficial y documentada del BCE → automático.
 *  - bcv: el BCV no ofrece API oficial; su web no se raspa → manual.
 *  - binance_p2p, okx_p2p, bingx_p2p, mexc_p2p: sin API pública documentada para anuncios P2P → manual.
 *  - bybit_p2p, bitget_p2p: API P2P solo para anunciantes con clave propia → manual hasta tener credencial.
 *  - yadio_cad: API con condiciones publicadas (citar yadio.io con enlace) → automático.
 *  - yadio (USD): carga manual; no se ha pedido automatizarlo.
 *  - dolarparalelo: sin API pública → manual.
 *  - manual_cad: el BCV no publica CAD; cruce USD/VES × CAD/USD cargado a mano → manual.
 * Un adaptador nuevo solo se añade aquí cuando su API y sus términos estén verificados.
 */
export const FX_ADAPTER_KEYS = [
  "ecb",
  "bcv",
  "binance_p2p",
  "bybit_p2p",
  "okx_p2p",
  "bingx_p2p",
  "bitget_p2p",
  "mexc_p2p",
  "yadio",
  "dolarparalelo",
  "manual_cad",
  "yadio_cad",
] as const;

export function getFxAdapter(adapterKey: string, sourceCode: string): FxSourceAdapter {
  if (!(FX_ADAPTER_KEYS as readonly string[]).includes(adapterKey)) throw new Error(`Adaptador FX desconocido: ${adapterKey}`);
  if (adapterKey === "ecb") return new EcbFxAdapter(sourceCode);
  if (adapterKey === "yadio_cad") return new YadioCadFxAdapter(sourceCode);
  return new ManualFxAdapter(sourceCode);
}
