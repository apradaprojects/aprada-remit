/** RateHistoryService · periodo y agrupación de las series. */
export function resolveRange(
  params: { range?: string; from?: string; to?: string },
  now: number,
  localToIso: (local: string) => string,
) {
  const preset = { "24h": 1440, "7d": 10080, "30d": 43200 } as Record<string, number>;
  let key = preset[params.range ?? ""] ? params.range! : "24h";
  let from = now - preset[key] * 60_000;
  let to = now;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (params.range === "custom" && day.test(params.from ?? "") && day.test(params.to ?? "")) {
    const a = Date.parse(localToIso(`${params.from}T00:00`));
    const b = Date.parse(localToIso(`${params.to}T23:59`));
    if (Number.isFinite(a) && Number.isFinite(b) && b > a) [key, from, to] = ["custom", a, b];
  }
  const minutes = Math.round((to - from) / 60_000);
  // Como mucho ~200 puntos por serie
  const bucket = Math.max(15, Math.ceil(minutes / 200));
  return { key, from: new Date(from).toISOString(), to: new Date(to).toISOString(), minutes, bucket };
}
