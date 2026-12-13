import type { FxFetchResult, FxSourceAdapter } from "./types";

/**
 * Yadio · referencia de mercado (no oficial) de dólar canadiense frente a bolívar.
 * API: https://api.yadio.io/exrates/CAD · Sin clave.
 * Condiciones (https://yadio.io/terms.html): uso gratuito citando yadio.io con enlace
 * dondequiera que se use o se muestre el dato; sin garantía de servicio.
 */
export const YADIO_CAD_URL = "https://api.yadio.io/exrates/CAD";

/** Exige base CAD y un VES positivo: nunca se deduce ni se sustituye el valor. */
export function parseYadioCad(body: unknown): { value: string; observedAt: Date } | null {
  const data = body as { base?: unknown; timestamp?: unknown; CAD?: { VES?: unknown } } | null;
  const ves = data?.CAD?.VES;
  const ts = data?.timestamp;
  if (data?.base !== "CAD" || typeof ves !== "number" || !Number.isFinite(ves) || ves <= 0) return null;
  if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0) return null;
  return { value: String(ves), observedAt: new Date(ts) };
}

export class YadioCadFxAdapter implements FxSourceAdapter {
  readonly method = "documented_api" as const;
  constructor(
    readonly sourceCode: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}
  isAutomated() {
    return true;
  }
  async fetchLatest(signal?: AbortSignal): Promise<FxFetchResult> {
    let res: Response;
    try {
      res = await this.fetchImpl(YADIO_CAD_URL, { signal, headers: { accept: "application/json" }, cache: "no-store" });
    } catch (e) {
      return { ok: false, error: `Sin conexión con Yadio: ${(e as Error).message}`.slice(0, 300), retriable: true };
    }
    if (!res.ok) return { ok: false, error: `Yadio respondió HTTP ${res.status}`, retriable: res.status >= 500 || res.status === 429 };
    const parsed = parseYadioCad(await res.json().catch(() => null));
    if (!parsed) return { ok: false, error: "Respuesta de Yadio con formato inesperado", retriable: false };
    return {
      ok: true,
      observation: {
        sourceCode: this.sourceCode,
        value: parsed.value,
        baseCurrency: "CAD",
        quoteCurrency: "VES",
        observedAt: parsed.observedAt,
        validFrom: parsed.observedAt,
        rawPayload: { base: "CAD", VES: parsed.value, timestamp: parsed.observedAt.getTime() },
      },
    };
  }
}
