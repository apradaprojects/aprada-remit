import type { FxFetchResult, FxSourceAdapter } from "./types";

/**
 * Adaptador para fuentes sin API verificada: el valor lo introduce un administrador
 * desde FX CONTROL (queda registrado con su autor en exchange_rate_observations).
 */
export class ManualFxAdapter implements FxSourceAdapter {
  readonly method = "manual" as const;
  constructor(readonly sourceCode: string) {}
  isAutomated() {
    return false;
  }
  async fetchLatest(): Promise<FxFetchResult> {
    return { ok: false, error: "Fuente de carga manual: no admite consulta automática.", retriable: false };
  }
}
