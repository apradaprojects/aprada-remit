import type { FxFetchResult, FxSourceAdapter } from "./types";

/**
 * Banco Central Europeo · tipos de referencia del euro (API oficial y documentada).
 * Documentación: https://data.ecb.europa.eu/help/api/data
 * Serie EXR D.USD.EUR.SP00.A = dólares por 1 euro, publicación diaria hacia las 16:00 CET
 * (sin datos en fines de semana ni festivos TARGET). Datos públicos de reutilización libre
 * citando la fuente. No requiere clave.
 */
export const ECB_URL =
  "https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?lastNObservations=1&format=csvdata&detail=dataonly";

/** Interpreta la respuesta csvdata (cabecera con TIME_PERIOD y OBS_VALUE). Exportado para pruebas. */
export function parseEcbCsv(csv: string): { value: string; period: string } | null {
  const lines = csv.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return null;
  const header = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
  const iPeriod = header.indexOf("TIME_PERIOD");
  const iValue = header.indexOf("OBS_VALUE");
  if (iPeriod < 0 || iValue < 0) return null;
  const row = lines[lines.length - 1].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
  const period = row[iPeriod];
  const value = row[iValue];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(period ?? "") || !/^\d+(\.\d+)?$/.test(value ?? "") || Number(value) <= 0) return null;
  return { value, period };
}

export class EcbFxAdapter implements FxSourceAdapter {
  readonly method = "official_api" as const;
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
      res = await this.fetchImpl(ECB_URL, { signal, headers: { accept: "text/csv" }, cache: "no-store" });
    } catch (e) {
      return { ok: false, error: `Sin conexión con el BCE: ${(e as Error).message}`.slice(0, 300), retriable: true };
    }
    if (!res.ok) return { ok: false, error: `El BCE respondió HTTP ${res.status}`, retriable: res.status >= 500 || res.status === 429 };
    const parsed = parseEcbCsv(await res.text());
    if (!parsed) return { ok: false, error: "Respuesta del BCE con formato inesperado", retriable: false };
    // Tipo de referencia del día: se fija a las 16:00 CET (15:00 UTC en invierno); se usa
    // el mediodía UTC del periodo como instante del dato para no adelantarlo.
    const observedAt = new Date(`${parsed.period}T14:00:00Z`);
    return {
      ok: true,
      observation: {
        sourceCode: this.sourceCode,
        value: parsed.value,
        baseCurrency: "EUR",
        quoteCurrency: "USD",
        observedAt,
        validFrom: observedAt,
        rawPayload: { series: "EXR.D.USD.EUR.SP00.A", period: parsed.period, value: parsed.value },
      },
    };
  }
}
