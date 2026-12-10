import { ManualFxAdapter } from "./manual";
import type { FxSourceAdapter } from "./types";

/**
 * Registro de adaptadores por adapter_key (columna de exchange_sources).
 * Fase 1: todas las fuentes en modo manual. En la Fase 5 se sustituirán por
 * adaptadores automáticos SOLO cuando la API y sus términos estén verificados.
 */
export const FX_ADAPTER_KEYS = [
  "bcv",
  "binance_p2p",
  "bybit_p2p",
  "okx_p2p",
  "bingx_p2p",
  "bitget_p2p",
  "mexc_p2p",
  "yadio",
  "dolarparalelo",
] as const;

const registry = new Map<string, FxSourceAdapter>(FX_ADAPTER_KEYS.map((k) => [k, new ManualFxAdapter(k)]));

export function getFxAdapter(adapterKey: string): FxSourceAdapter {
  const adapter = registry.get(adapterKey);
  if (!adapter) throw new Error(`Adaptador FX desconocido: ${adapterKey}`);
  return adapter;
}
