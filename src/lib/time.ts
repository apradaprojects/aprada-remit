/** Zona horaria del negocio (informes, programación de tasas). */
export const BUSINESS_TZ = "Europe/Madrid";

function tzOffsetMs(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const g = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - (ms - (ms % 1000));
}

/**
 * Convierte una hora local "YYYY-MM-DDTHH:mm" de Europe/Madrid a ISO UTC,
 * respetando el horario de verano (CET/CEST).
 */
export function madridLocalToIso(local: string, timeZone = BUSINESS_TZ): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) throw new Error("Formato de fecha no válido");
  const [, y, mo, d, hh, mm] = m.map(Number);
  const guess = Date.UTC(y, mo - 1, d, hh, mm);
  let ts = guess - tzOffsetMs(guess, timeZone);
  ts = guess - tzOffsetMs(ts, timeZone);
  return new Date(ts).toISOString();
}

/** "YYYY-MM-DDTHH:mm" de un instante, en hora de Madrid (para inputs datetime-local). */
export function toMadridLocalInput(date: Date, timeZone = BUSINESS_TZ): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(date);
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

export function formatMadrid(value: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { dateStyle: "short", timeStyle: "short" }) {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-ES", { timeZone: BUSINESS_TZ, ...opts });
}

/** Instante actual en el servidor (componentes de servidor: se evalúa una vez por petición). */
export function serverNowMs(): number {
  return Date.now();
}
