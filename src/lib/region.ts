import type { SourceCurrency } from "@/lib/money";

/** Cookie con la moneda de envío elegida (o detectada) por el visitante. */
export const CURRENCY_COOKIE = "ar_send_currency";

// Europa: se envía en EUR (zona euro y resto de Europa donde operamos con cuentas en euros).
const EUR_COUNTRIES = new Set([
  "ES", "PT", "FR", "IT", "DE", "NL", "BE", "LU", "IE", "AT", "FI", "GR", "CY", "MT", "SI", "SK", "EE", "LV", "LT", "HR",
  "AD", "MC", "SM", "VA", "ME", "XK",
  "PL", "CZ", "HU", "RO", "BG", "SE", "DK", "NO", "IS", "CH", "LI", "GB",
]);

export function isSourceCurrency(v: unknown): v is SourceCurrency {
  return v === "EUR" || v === "USD" || v === "CAD";
}

/** Moneda de envío según el país desde el que se envía (ISO 3166-1 alfa-2). */
export function currencyForCountry(country: string | null | undefined): SourceCurrency | null {
  const c = country?.trim().toUpperCase();
  if (!c) return null;
  if (c === "CA") return "CAD";
  if (c === "US" || c === "PR") return "USD";
  if (EUR_COUNTRIES.has(c)) return "EUR";
  return null;
}

/** Respaldo en el navegador: región de los idiomas preferidos (es-ES → EUR, en-CA / fr-CA → CAD, en-US → USD). */
export function currencyFromLocales(locales: readonly string[] | undefined): SourceCurrency | null {
  for (const l of locales ?? []) {
    const region = l.split(/[-_]/)[1];
    const cur = region && region.length === 2 ? currencyForCountry(region) : null;
    if (cur) return cur;
  }
  return null;
}
