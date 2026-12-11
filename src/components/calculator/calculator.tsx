"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, Clock3, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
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

const intl = { es: "es-ES", en: "en-US" } as const;

export function Calculator({ t, locale }: { t: Dictionary["calculator"]; locale: "es" | "en" }) {
  const [currency, setCurrency] = useState<"EUR" | "USD">("EUR");
  const [payout, setPayout] = useState<"VES" | "USDT">("VES");
  const [amount, setAmount] = useState("100");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);

  const fmt = useMemo(
    () => (value: string, cur: string) =>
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

  return (
    <Card className="w-full gap-0 overflow-hidden py-0 shadow-lg shadow-navy-900/5">
      <CardHeader className="border-b bg-navy-50/50 py-4">
        <CardTitle className="text-base">{t.title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 py-5">
        <div className="rounded-lg border p-3 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/15">
          <label htmlFor="send-amount" className="text-xs text-muted-foreground">{t.youSend}</label>
          <div className="mt-1 flex items-center gap-3">
            <input
              id="send-amount"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))}
              className="tabular w-full min-w-0 bg-transparent text-3xl font-semibold tracking-tight outline-none"
              aria-invalid={!valid}
            />
            <div role="radiogroup" aria-label="Moneda" className="flex shrink-0 rounded-md bg-muted p-0.5">
              {(["EUR", "USD"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={currency === c}
                  onClick={() => setCurrency(c)}
                  className={cn(
                    "rounded px-3 py-1.5 text-sm font-medium transition-colors",
                    currency === c ? "bg-white text-navy-900 shadow-xs" : "text-muted-foreground",
                  )}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex justify-center">
          <span className="flex size-8 items-center justify-center rounded-full border bg-white text-muted-foreground">
            <ArrowDown className="size-4" />
          </span>
        </div>

        <div className="rounded-lg bg-navy-900 p-3 text-white">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-white/60">{t.theyReceive}</p>
            <div role="radiogroup" aria-label={locale === "es" ? "Moneda de cobro" : "Payout currency"} className="flex shrink-0 rounded-md bg-white/10 p-0.5">
              {(["VES", "USDT"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={payout === c}
                  onClick={() => setPayout(c)}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                    payout === c ? "bg-white text-navy-900" : "text-white/70",
                  )}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <p className="tabular mt-1 text-3xl font-semibold tracking-tight" aria-live="polite">
            {ok ? fmt(ok.receiveAmount, payout) : "—"}
          </p>
        </div>

        {preview && !preview.available && (
          <div className="flex gap-2 rounded-md bg-warning-soft p-3 text-sm text-warning">
            <Info className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">{t.unavailable}</p>
              <p className="text-xs opacity-90">{t.unavailableHint}</p>
            </div>
          </div>
        )}
        {preview && preview.available && "outOfRange" in preview && preview.outOfRange && (
          <p className="rounded-md bg-destructive-soft p-3 text-sm text-destructive">
            {t.outOfRange.replace("{min}", fmt(preview.limits.min, currency)).replace("{max}", fmt(preview.limits.max, currency))}
          </p>
        )}

        <dl className="space-y-2 text-sm">
          <Row label={t.fee} value={ok ? fmt(ok.feeAmount, currency) : "—"} />
          <Row label={t.amountConverted} value={ok ? fmt(ok.netAmount, currency) : "—"} />
          <Row
            label={t.rate}
            value={ok ? `1 ${currency} = ${new Intl.NumberFormat(intl[locale], { maximumFractionDigits: 4 }).format(Number(ok.rate))} ${payout}` : "—"}
          />
          <Separator />
          <div className="flex items-center justify-between text-muted-foreground">
            <dt className="flex items-center gap-1.5"><Clock3 className="size-3.5" />{t.validity}</dt>
            <dd>{t.validityValue}</dd>
          </div>
        </dl>
        <p className="text-xs leading-relaxed text-muted-foreground">{loading ? t.loading : t.conditions}</p>
        <Button asChild size="lg" className="w-full" aria-disabled={!ok}>
          <Link href="/registro">{t.cta}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular font-medium">{value}</dd>
    </div>
  );
}
