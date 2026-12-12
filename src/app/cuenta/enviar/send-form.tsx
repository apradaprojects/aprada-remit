"use client";

import { useActionState, useEffect, useState } from "react";
import { Calculator, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import { formatMoney, formatRate } from "@/lib/money";
import { createQuoteAction } from "./actions";

type Preview =
  | { available: false }
  | { available: true; outOfRange: true; limits: { min: string; max: string } }
  | { available: true; outOfRange?: false; feeAmount: string; netAmount: string; rate: string; receiveAmount: string; limits: { min: string; max: string } };

const newKey = () => crypto.randomUUID().replaceAll("-", "");

export function SendForm({
  beneficiaries,
  initialBeneficiary,
  initialKey,
  initialCurrency = "EUR",
}: {
  beneficiaries: Array<{ id: string; label: string; payout: "VES" | "USDT" }>;
  initialBeneficiary?: string;
  initialKey: string;
  initialCurrency?: "EUR" | "USD" | "CAD";
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createQuoteAction, {});
  const [currency, setCurrency] = useState(state.values?.currency ?? initialCurrency);
  const firstBen = beneficiaries.find((b) => b.id === initialBeneficiary) ?? beneficiaries[0];
  const [payout, setPayout] = useState<"VES" | "USDT">(
    (state.values?.payoutCurrency as "VES" | "USDT" | undefined) ?? firstBen?.payout ?? "VES",
  );
  const [beneficiaryId, setBeneficiaryId] = useState(state.values?.beneficiaryId ?? firstBen?.id ?? "");
  const eligible = beneficiaries.filter((b) => b.payout === payout);
  const [amount, setAmount] = useState(state.values?.amount ?? "100");
  const [preview, setPreview] = useState<Preview | null>(null);
  // Una clave por intento de cotización: los reenvíos del mismo formulario no duplican;
  // al cambiar moneda o importe es una cotización distinta y se genera otra clave.
  const [key, setKey] = useState(initialKey);
  const normalized = amount.replace(",", ".");
  const validAmount = /^\d{1,7}(\.\d{1,2})?$/.test(normalized);

  useEffect(() => {
    if (!validAmount) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/public/quote-preview?currency=${currency}&payout=${payout}&amount=${normalized}`, { signal: ctrl.signal });
        if (res.ok) setPreview(await res.json());
      } catch {
        /* abortado */
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [currency, payout, normalized, validAmount]);

  const shown = validAmount ? preview : null;
  const cur = currency as "EUR" | "USD" | "CAD";
  const ready = shown?.available && !("outOfRange" in shown && shown.outOfRange);

  return (
    <form action={action} className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-4">
        {state.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
        <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
          <div className="space-y-2">
            <Label htmlFor="currency">Moneda</Label>
            <NativeSelect id="currency" name="currency" value={currency} onChange={(e) => { setCurrency(e.target.value); setKey(newKey()); }}>
              <option value="EUR">EUR €</option>
              <option value="USD">USD $</option>
              <option value="CAD">CAD $</option>
            </NativeSelect>
          </div>
          <div className="space-y-2">
            <Label htmlFor="amount">Importe que envías</Label>
            <Input id="amount" name="amount" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setKey(newKey()); }}
              aria-invalid={Boolean(state.fieldErrors?.amount)} className="text-lg tabular" />
            <FieldError id="amount" message={state.fieldErrors?.amount} />
          </div>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium">Recibe en</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {([
              ["VES", "Bolívares (VES)", "Transferencia o Pago Móvil en Venezuela"],
              ["USDT", "USDT", "A una wallet en red TRON o Ethereum"],
            ] as const).map(([value, title, desc]) => (
              <label key={value} className="flex cursor-pointer items-start gap-3 rounded-lg border bg-white p-3 has-[:checked]:border-navy-900 has-[:checked]:ring-1 has-[:checked]:ring-navy-900">
                <input type="radio" name="payoutCurrency" value={value} checked={payout === value} className="mt-1"
                  onChange={() => {
                    setPayout(value);
                    setKey(newKey());
                    setBeneficiaryId(beneficiaries.find((b) => b.payout === value)?.id ?? "");
                  }} />
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-xs text-muted-foreground">{desc}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="space-y-2">
          <Label htmlFor="beneficiaryId">Beneficiario</Label>
          <NativeSelect id="beneficiaryId" name="beneficiaryId" value={beneficiaryId} onChange={(e) => setBeneficiaryId(e.target.value)}>
            {eligible.length === 0 && (
              <option value="">{payout === "USDT" ? "Sin beneficiarios con wallet USDT (puedes cotizar igualmente)" : "Sin beneficiarios (puedes cotizar igualmente)"}</option>
            )}
            {eligible.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </NativeSelect>
        </div>
        <input type="hidden" name="idempotencyKey" value={key} />
      </div>

      <div className="rounded-3xl bg-navy-900 p-6 text-white shadow-lg shadow-navy-900/20">
        <p className="text-xs tracking-wide text-navy-200 uppercase">Vista previa</p>
        {!shown && <p className="mt-3 text-sm text-navy-200">Introduce un importe.</p>}
        {shown && !shown.available && <p className="mt-3 text-sm text-navy-200">Ahora mismo no hay una tasa activa para {currency} → {payout}. Inténtalo más tarde.</p>}
        {shown?.available && "outOfRange" in shown && shown.outOfRange && (
          <p className="mt-3 text-sm text-navy-200">El importe debe estar entre {formatMoney(shown.limits.min, cur)} y {formatMoney(shown.limits.max, cur)}.</p>
        )}
        {ready && shown.available && !shown.outOfRange && (
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-navy-200">Comisión</dt><dd className="tabular">{formatMoney(shown.feeAmount, cur)}</dd></div>
            <div className="flex justify-between"><dt className="text-navy-200">Se convierte</dt><dd className="tabular">{formatMoney(shown.netAmount, cur)}</dd></div>
            <div className="flex justify-between"><dt className="text-navy-200">Tasa</dt><dd className="tabular">1 {currency} = {formatRate(shown.rate)} {payout}</dd></div>
            <div className="mt-3 border-t border-white/15 pt-3">
              <dt className="text-navy-200">{payout === "USDT" ? "Recibe en su wallet" : "Recibe en Venezuela"}</dt>
              <dd className="text-3xl font-bold tracking-tight tabular">{formatMoney(shown.receiveAmount, payout)}</dd>
            </div>
          </dl>
        )}
        <Button type="submit" variant="secondary" className="mt-5 h-12 w-full bg-white font-semibold text-navy-900 hover:bg-white/90" disabled={!ready || pending || !key}>
          {pending ? <Loader2 className="animate-spin" /> : <Calculator />}
          Obtener cotización garantizada
        </Button>
        <p className="mt-2 text-xs text-navy-200">La cotización fija la tasa durante 10 minutos.</p>
      </div>
    </form>
  );
}
