"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, Clock3, Info } from "lucide-react";
import { CurrencyFlag } from "@/components/brand/flags";
import { cn } from "@/lib/utils";
import { CURRENCY_COOKIE, currencyFromLocales } from "@/lib/region";
import type { Dictionary } from "@/lib/i18n/es";

type Preview =
  | { available: false }
  | { available: true; outOfRange: true; limits: { min: string; max: string } }
  | {
      available: true;
      outOfRange?: false;
      sendAmount: string;
      feeAmount: string;
      netAmount: string;
      rate: string;
      receiveAmount: string;
      validitySeconds: number;
      limits: { min: string; max: string };
    };

type Send = "EUR" | "USD" | "CAD";
type Payout = "VES" | "USDT";

const intl = { es: "es-ES", en: "en-US" } as const;

/**
 * Calculadora pública. Los importes salen siempre de /api/public/quote-preview (tasa comercial activa
 * en el servidor): el cliente nunca ve la tasa de referencia ni el margen.
 */
export function Calculator({
  t,
  locale,
  initialCurrency = "EUR",
  detected = false,
}: {
  t: Dictionary["calculator"];
  locale: "es" | "en";
  /** Moneda del país desde el que se envía (cookie o país de la conexión). */
  initialCurrency?: Send;
  /** false: el servidor no pudo saberlo; se intenta con la región del idioma del navegador. */
  detected?: boolean;
}) {
  const [mode, setMode] = useState<"send" | "convert">("send");
  const [currency, setCurrencyState] = useState<Send>(initialCurrency);

  // Respaldo sin país conocido: región del idioma del navegador (en-CA → CAD, en-US → USD, es-ES → EUR).
  useEffect(() => {
    if (detected) return;
    const guess = currencyFromLocales(navigator.languages?.length ? navigator.languages : [navigator.language]);
    if (!guess) return;
    const id = requestAnimationFrame(() => setCurrencyState(guess));
    return () => cancelAnimationFrame(id);
  }, [detected]);

  // La elección del usuario se recuerda (1 año) y también se usa al crear el envío.
  const setCurrency = (c: Send) => {
    setCurrencyState(c);
    document.cookie = `${CURRENCY_COOKIE}=${c}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  };
  const [payout, setPayout] = useState<Payout>("VES");
  const [amount, setAmount] = useState("100");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  const fmt = useMemo(
    () => (value: string | number, cur: string) =>
      cur === "USDT"
        ? `${new Intl.NumberFormat(intl[locale], { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} USDT`
        : new Intl.NumberFormat(intl[locale], {
            style: "currency",
            currency: cur,
            currencyDisplay: cur === "VES" ? "code" : "symbol",
            minimumFractionDigits: 2,
          }).format(Number(value)),
    [locale],
  );
  const fmtRate = (rate: string) => new Intl.NumberFormat(intl[locale], { maximumFractionDigits: 4 }).format(Number(rate));

  const normalized = amount.replace(",", ".");
  const valid = /^\d{1,7}(\.\d{1,2})?$/.test(normalized) && Number(normalized) > 0;

  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/public/quote-preview?currency=${currency}&payout=${payout}&amount=${normalized}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (res.ok) setPreview((await res.json()) as Preview);
      } catch {
        /* petición cancelada */
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [currency, payout, normalized, valid]);

  const ok = preview && preview.available && !("outOfRange" in preview && preview.outOfRange) ? preview : null;
  // Pestaña Convertir: importe íntegro a la tasa comercial, sin comisión (orientativo).
  const converted = ok && valid ? Math.round(Number(normalized) * Number(ok.rate) * 100) / 100 : null;
  const received = mode === "send" ? (ok ? fmt(ok.receiveAmount, payout) : "—") : converted !== null ? fmt(converted, payout) : "—";

  return (
    <div className="mx-auto w-full max-w-[31rem]">
      <div role="tablist" aria-label={t.title} className="mx-auto mb-3 grid grid-cols-2 rounded-full bg-black/25 p-1.5 ring-1 ring-white/15 backdrop-blur sm:w-[115%] sm:-translate-x-[6.5%]">
        {(
          [
            ["send", t.tabSend],
            ["convert", t.tabConvert],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={mode === key}
            onClick={() => setMode(key)}
            className={cn(
              "h-11 rounded-full text-base font-semibold transition-colors",
              mode === key ? "bg-primary text-white shadow-lg" : "text-white/90 hover:text-white",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="rounded-[1.75rem] bg-[#e9eff3]/95 p-3.5 shadow-2xl shadow-navy-950/20 ring-1 ring-white/60 backdrop-blur sm:p-4">
        <h2 className="px-1 pb-2.5 text-sm font-semibold text-navy-950">{t.title}</h2>

        <div className="flex h-12 items-center gap-2.5 rounded-2xl bg-white px-4 text-sm">
          <CurrencyFlag code="VES" className="size-5" />
          <span className="text-muted-foreground">{t.sendingTo}</span>
          <span className="font-semibold text-navy-950">{t.country}</span>
        </div>

        <div className="mt-3 rounded-2xl bg-white px-4 pt-3 pb-5 focus-within:ring-2 focus-within:ring-navy-900/70">
          <label htmlFor="send-amount" className="text-xs text-muted-foreground">{t.youSend}</label>
          <div className="mt-1 flex items-center gap-3">
            <CurrencySelect
              label={t.sendCurrency}
              value={currency}
              options={["EUR", "USD", "CAD"]}
              onChange={(v) => setCurrency(v as Send)}
            />
            <input
              id="send-amount"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))}
              className="tabular w-full min-w-0 bg-transparent text-right text-3xl font-bold tracking-tight text-navy-950 outline-none sm:text-[2rem]"
              aria-invalid={!valid}
            />
          </div>
        </div>

        <div className="relative z-10 -my-3 flex justify-center px-2">
          <span className="tabular inline-flex max-w-full items-center gap-1.5 rounded-full bg-[#e0f4ec] px-3.5 py-1.5 text-xs font-medium text-navy-900 shadow-sm ring-1 ring-black/5">
            <span className="truncate">
              {t.ratePill}: {ok ? `1 ${currency} = ${fmtRate(ok.rate)} ${payout}` : "—"}
            </span>
            <span title={t.conditions} className="shrink-0"><Info className="size-3.5 opacity-70" aria-hidden /></span>
          </span>
        </div>

        <div className={cn("rounded-2xl bg-white px-4 pt-5 pb-3", mode === "convert" && "ring-1 ring-navy-900/10")}>
          <p className="text-xs text-muted-foreground">{mode === "send" ? t.theyReceive : t.convertResult}</p>
          <div className="mt-1 flex items-center gap-3">
            <CurrencySelect
              label={t.payoutCurrency}
              value={payout}
              options={["VES", "USDT"]}
              onChange={(v) => setPayout(v as Payout)}
            />
            <p className="tabular w-full min-w-0 truncate text-right text-3xl font-bold tracking-tight text-navy-950 sm:text-[2rem]" aria-live="polite">
              {received}
            </p>
          </div>
        </div>

        {preview && !preview.available && (
          <div className="mt-3 flex gap-2 rounded-2xl bg-warning-soft p-3 text-sm text-warning">
            <Info className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">{t.unavailable}</p>
              <p className="text-xs opacity-90">{t.unavailableHint}</p>
            </div>
          </div>
        )}
        {preview && preview.available && "outOfRange" in preview && preview.outOfRange && (
          <p className="mt-3 rounded-2xl bg-destructive-soft p-3 text-sm text-destructive">
            {t.outOfRange.replace("{min}", fmt(preview.limits.min, currency)).replace("{max}", fmt(preview.limits.max, currency))}
          </p>
        )}

        {mode === "send" ? (
          <>
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              aria-expanded={showDetails}
              className="mt-3 flex w-full items-center justify-between px-1 py-2 text-sm"
            >
              <span className="font-semibold text-navy-950">{t.total}</span>
              <span className="tabular flex items-center gap-1.5 font-semibold text-navy-950">
                {ok ? fmt(ok.sendAmount, currency) : "—"}
                <ChevronDown className={cn("size-4 transition-transform", showDetails && "rotate-180")} aria-label={t.details} />
              </span>
            </button>
            {showDetails && (
              <dl className="mb-1 space-y-2 rounded-2xl bg-white/70 px-4 py-3 text-sm">
                <Row label={t.fee} value={ok ? fmt(ok.feeAmount, currency) : "—"} />
                <Row label={t.amountConverted} value={ok ? fmt(ok.netAmount, currency) : "—"} />
                <Row label={t.rate} value={ok ? `1 ${currency} = ${fmtRate(ok.rate)} ${payout}` : "—"} />
                <div className="flex items-center justify-between text-muted-foreground">
                  <dt className="flex items-center gap-1.5"><Clock3 className="size-3.5" />{t.validity}</dt>
                  <dd className="text-right">{t.validityValue}</dd>
                </div>
              </dl>
            )}
            <Link
              href="/registro"
              aria-disabled={!ok}
              className="mt-2 flex h-14 w-full items-center justify-center rounded-full bg-primary text-base font-semibold text-white transition-colors hover:bg-[var(--brand-hover)]"
            >
              {t.start}
            </Link>
          </>
        ) : (
          <>
            <p className="mt-3 px-1 text-xs leading-relaxed text-muted-foreground">{t.convertNote}</p>
            <button
              type="button"
              onClick={() => setMode("send")}
              className="mt-3 flex h-14 w-full items-center justify-center rounded-full bg-primary text-base font-semibold text-white transition-colors hover:bg-[var(--brand-hover)]"
            >
              {t.convertCta}
            </button>
          </>
        )}
        <p className="mt-3 px-1 text-[11px] leading-relaxed text-muted-foreground">{loading ? t.loading : t.conditions}</p>
      </div>
    </div>
  );
}

function CurrencySelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly ("EUR" | "USD" | "CAD" | "VES" | "USDT")[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative flex shrink-0 items-center gap-2 rounded-full py-1 pr-1 hover:bg-muted">
      <CurrencyFlag code={value as "EUR"} />
      <span className="text-base font-semibold text-navy-950">{value}</span>
      <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 cursor-pointer appearance-none opacity-0"
      >
        {options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
      </select>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular text-right font-medium">{value}</dd>
    </div>
  );
}
