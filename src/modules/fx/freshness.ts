/**
 * Estado de frescura de un indicador. Nunca se presenta un dato antiguo como actual.
 */
export type FxFreshness = "fresh" | "stale" | "no_data" | "error";

export function freshness(
  lastObservedAt: Date | null,
  staleAfterMinutes: number,
  lastError: string | null,
  now: Date = new Date(),
): FxFreshness {
  if (!lastObservedAt) return lastError ? "error" : "no_data";
  const ageMinutes = (now.getTime() - lastObservedAt.getTime()) / 60000;
  return ageMinutes > staleAfterMinutes ? "stale" : "fresh";
}
