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
  | { available: true; outOfRange?: false; feeAmount: string; netAmount: string; rate: string; receiveAmountVes: string; limits: { min: string; max: string } };

const newKey = () => crypto.randomUUID().replaceAll("-", "");

export function SendForm({
  beneficiaries,
  initialBeneficiary,
  initialKey,
}: {
  beneficiaries: Array<{ id: string; label: string }>;
  initialBeneficiary?: string;
  initialKey: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createQuoteAction, {});
  const [currency, setCurrency] = useState(state.values?.currency ?? "EUR");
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
        const res = await fetch(`/api/public/quote-preview?currency=${currency}&amount=${normalized}`, { signal: ctrl.signal });
        if (res.ok) setPreview(await res.json());
      } catch {
        /* abortado */
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [currency, normalized, validAmount]);

  const shown = validAmount ? preview : null;
  const cur = currency as "EUR" | "USD";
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
            </NativeSelect>
          </div>
          <div className="space-y-2">
            <Label htmlFor="amount">Importe que envías</Label>
            <Input id="amount" name="amount" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setKey(newKey()); }}
              aria-invalid={Boolean(state.fieldErrors?.amount)} className="text-lg tabular" />
            <FieldError id="amount" message={state.fieldErrors?.amount} />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="beneficiaryId">Beneficiario</Label>
          <NativeSelect id="beneficiaryId" name="beneficiaryId" defaultValue={initialBeneficiary ?? beneficiaries[0]?.id ?? ""}>
            {beneficiaries.length === 0 && <option value="">Sin beneficiarios (puedes cotizar igualmente)</option>}
            {beneficiaries.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </NativeSelect>
        </div>
        <input type="hidden" name="idempotencyKey" value={key} />
      </div>

      <div className="rounded-xl border bg-navy-950 p-5 text-white">
        <p className="text-xs tracking-wide text-navy-200 uppercase">Vista previa</p>
        {!shown && <p className="mt-3 text-sm text-navy-200">Introduce un importe.</p>}
        {shown && !shown.available && <p className="mt-3 text-sm text-navy-200">Ahora mismo no hay una tasa activa para {currency}. Inténtalo más tarde.</p>}
        {shown?.available && "outOfRange" in shown && shown.outOfRange && (
          <p className="mt-3 text-sm text-navy-200">El importe debe estar entre {formatMoney(shown.limits.min, cur)} y {formatMoney(shown.limits.max, cur)}.</p>
        )}
        {ready && shown.available && !shown.outOfRange && (
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-navy-200">Comisión</dt><dd className="tabular">{formatMoney(shown.feeAmount, cur)}</dd></div>
            <div className="flex justify-between"><dt className="text-navy-200">Se convierte</dt><dd className="tabular">{formatMoney(shown.netAmount, cur)}</dd></div>
            <div className="flex justify-between"><dt className="text-navy-200">Tasa</dt><dd className="tabular">1 {currency} = {formatRate(shown.rate)} VES</dd></div>
            <div className="mt-3 border-t border-white/15 pt-3">
              <dt className="text-navy-200">Recibe en Venezuela</dt>
              <dd className="text-2xl font-semibold tabular">{formatMoney(shown.receiveAmountVes, "VES")}</dd>
            </div>
          </dl>
        )}
        <Button type="submit" variant="secondary" className="mt-5 w-full" disabled={!ready || pending || !key}>
          {pending ? <Loader2 className="animate-spin" /> : <Calculator />}
          Obtener cotización garantizada
        </Button>
        <p className="mt-2 text-xs text-navy-200">La cotización fija la tasa durante 10 minutos.</p>
      </div>
    </form>
  );
}
