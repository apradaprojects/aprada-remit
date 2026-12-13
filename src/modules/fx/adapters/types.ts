/**
 * Puerto de fuentes cambiarias. Cada fuente tiene su adaptador independiente.
 * Un adaptador NUNCA devuelve el valor de otra fuente si la suya falla.
 */
export type FxFetchMethod = "official_api" | "documented_api" | "manual" | "licensed_feed";

export interface FxObservation {
  sourceCode: string;
  value: string; // decimal como texto para no perder precisión
  baseCurrency: "USD" | "EUR" | "USDT" | "CAD";
  quoteCurrency: "VES" | "USD";
  observedAt: Date; // fecha del dato según la fuente
  validFrom?: Date;
  validUntil?: Date;
  rawPayload?: unknown;
}

export type FxFetchResult =
  | { ok: true; observation: FxObservation }
  | { ok: false; error: string; retriable: boolean };

export interface FxSourceAdapter {
  readonly sourceCode: string;
  readonly method: FxFetchMethod;
  /** true si puede consultar automáticamente (API verificada y credencial configurada) */
  isAutomated(): boolean;
  fetchLatest(signal?: AbortSignal): Promise<FxFetchResult>;
}
