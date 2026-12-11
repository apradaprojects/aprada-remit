export const SOURCE_STATUS = {
  available: { label: "Disponible", variant: "success" },
  stale: { label: "Dato antiguo", variant: "warning" },
  disconnected: { label: "Sin consultar", variant: "muted" },
  error: { label: "Error de consulta", variant: "destructive" },
  manual: { label: "Carga manual", variant: "muted" },
} as const;

export const METHOD_LABEL: Record<string, string> = {
  official_api: "API oficial",
  documented_api: "API documentada",
  licensed_feed: "Proveedor licenciado",
  manual: "Manual",
};

export const KIND_LABEL: Record<string, string> = { official: "Oficial", p2p: "P2P", aggregator: "Agregador" };

export type FxOverviewRow = {
  code: string; name: string; kind: string; base_currency: string; quote_currency: string; fetch_method: string;
  status: keyof typeof SOURCE_STATUS; is_enabled: boolean; terms_verified: boolean; refresh_interval_minutes: number;
  stale_after_minutes: number; reliability_score: number; notes: string | null; docs_url: string | null;
  last_value: number | null; last_observed_at: string | null; previous_value: number | null; change_percent: number | null;
  last_attempt_at: string | null; last_error: string | null; is_stale: boolean | null;
};

/** Estado mostrado: un dato antiguo se marca siempre como tal, sea manual o automático. */
export function displayStatus(r: Pick<FxOverviewRow, "status" | "is_stale" | "last_value" | "is_enabled">) {
  if (!r.is_enabled) return { label: "Deshabilitada", variant: "muted" as const };
  if (r.is_stale) return SOURCE_STATUS.stale;
  if (r.last_value == null && r.status === "manual") return { label: "Sin datos", variant: "warning" as const };
  return SOURCE_STATUS[r.status];
}
