import type { SourceCurrency } from "@/lib/money";

/** Minúsculas, sin tildes ni espacios sobrantes. */
export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const CURRENCY_WORDS: [RegExp, SourceCurrency][] = [
  [/€|\beur(os?)?\b/, "EUR"],
  [/\bcad\b|c\$|\bcanadienses?\b/, "CAD"],
  [/\$|\busd\b|\bdolar(es)?\b/, "USD"],
];

/**
 * Lee un importe escrito a mano: "100", "100,50", "1.000", "1.250,75", "€200", "150 usd".
 * Devuelve el importe con punto decimal y como mucho dos decimales, o null.
 */
export function parseAmount(raw: string): { amount: string; currency?: SourceCurrency } | null {
  const text = normalizeText(raw);
  let currency: SourceCurrency | undefined;
  for (const [re, cur] of CURRENCY_WORDS) {
    if (re.test(text)) {
      currency = cur;
      break;
    }
  }
  const m = text.match(/\d[\d.,]*/);
  if (!m) return null;
  let n = m[0].replace(/[.,]$/, "");
  const lastDot = n.lastIndexOf(".");
  const lastComma = n.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    // El último separador es el decimal
    const dec = Math.max(lastDot, lastComma);
    n = n.slice(0, dec).replace(/[.,]/g, "") + "." + n.slice(dec + 1);
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? "," : ".";
    const parts = n.split(sep);
    const tail = parts[parts.length - 1];
    // "1.000" o "1,000" (varios grupos de 3) = miles; "100,5" / "100.50" = decimales
    if (parts.length > 2 || tail.length === 3) n = parts.join("");
    else n = parts.join(".");
  }
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(n)) return null;
  if (Number(n) <= 0) return null;
  return { amount: n, currency };
}

/** Código de vinculación: 8 caracteres sin ambigüedades (sin 0/O/1/I), mostrado como ABCD-EFGH. */
export const LINK_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function parseLinkCommand(raw: string): string | null {
  const m = normalizeText(raw).match(/^(?:vincular|link)\s+([a-z0-9-]{8,12})$/);
  if (!m) return null;
  const code = m[1].replace(/-/g, "").toUpperCase();
  if (code.length !== 8 || [...code].some((c) => !LINK_CODE_ALPHABET.includes(c))) return null;
  return code;
}

export function parseOrderReference(raw: string): string | null {
  const m = raw.toUpperCase().match(/\b(YU|AR)-\d{6}-[A-Z0-9]{6}\b/);
  return m ? m[0] : null;
}

/** Número de teléfono en formato E.164 (+34600111222) o null. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (digits.length < 7 || digits.length > 15 || digits.startsWith("0")) return null;
  return `+${digits}`;
}
