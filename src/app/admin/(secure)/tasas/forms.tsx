"use client";

import { useActionState, useMemo, useState } from "react";
import { CalendarClock, Loader2, Play, Plus, PowerOff } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError, TextField } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import { computeQuote, formatMoney, formatRate, type FeeSchedule } from "@/lib/money";
import { createFeeAction, createRateAction, rateDecisionAction } from "./actions";

function Feedback({ state }: { state: ActionState }) {
  if (state.error) return <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>;
  if (state.ok) return <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>;
  return null;
}

export function FeeForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(createFeeAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  return (
    <form key={state.ok ?? JSON.stringify(v)} action={action} className="grid gap-3 sm:grid-cols-2" noValidate>
      <div className="sm:col-span-2"><Feedback state={state} /></div>
      <TextField id="fee-name" name="name" label="Nombre" defaultValue={v.name ?? ""} error={e.name} className="sm:col-span-2" placeholder="Estándar EUR 2026" />
      <div className="space-y-2">
        <Label htmlFor="fee-currency">Moneda</Label>
        <NativeSelect id="fee-currency" name="currency" defaultValue={v.currency ?? "EUR"}><option>EUR</option><option>USD</option></NativeSelect>
      </div>
      <div className="space-y-2">
        <Label htmlFor="fee-payout">Recibe en</Label>
        <NativeSelect id="fee-payout" name="payoutCurrency" defaultValue={v.payoutCurrency ?? "VES"}><option value="VES">VES (bolívares)</option><option value="USDT">USDT</option></NativeSelect>
      </div>
      <TextField id="fee-fixed" name="fixedAmount" label="Fijo" inputMode="decimal" defaultValue={v.fixedAmount ?? "2"} error={e.fixedAmount} />
      <TextField id="fee-percent" name="percent" label="Porcentaje (%)" inputMode="decimal" defaultValue={v.percent ?? "1.5"} error={e.percent} />
      <TextField id="fee-min" name="minFee" label="Comisión mínima" inputMode="decimal" defaultValue={v.minFee ?? "3"} error={e.minFee} />
      <TextField id="fee-max" name="maxFee" label="Comisión máxima (opcional)" inputMode="decimal" defaultValue={v.maxFee ?? ""} error={e.maxFee} />
      <TextField id="fee-minsend" name="minSend" label="Envío mínimo" inputMode="decimal" defaultValue={v.minSend ?? "20"} error={e.minSend} />
      <TextField id="fee-maxsend" name="maxSend" label="Envío máximo" inputMode="decimal" defaultValue={v.maxSend ?? "3000"} error={e.maxSend} />
      <div className="sm:col-span-2">
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Plus />}Crear comisión</Button>
      </div>
    </form>
  );
}

export type FeeOption = FeeSchedule & { id: string; name: string; currency: "EUR" | "USD" | "CAD"; payout: "VES" | "USDT" };
export type SourceOption = { code: string; name: string; base: string };

export function RateForm({ fees, sources, canCreate }: { fees: FeeOption[]; sources: SourceOption[]; canCreate: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createRateAction, {});
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  const [currency, setCurrency] = useState<"EUR" | "USD" | "CAD">((v.currency as "EUR" | "USD" | "CAD") ?? "EUR");
  const [mode, setMode] = useState(v.mode ?? "margin");
  const [rate, setRate] = useState(v.rate ?? "");
  const [ref, setRef] = useState(v.referenceRate ?? "");
  const [margin, setMargin] = useState(v.margin ?? "3");
  const [payout, setPayout] = useState<"VES" | "USDT">((v.payoutCurrency as "VES" | "USDT") ?? "VES");
  const currencyFees = fees.filter((f) => f.currency === currency && f.payout === payout);
  const [feeId, setFeeId] = useState(v.feeId ?? currencyFees[0]?.id ?? "");
  const fee = currencyFees.find((f) => f.id === feeId) ?? currencyFees[0];

  // Vista previa local (la BD recalcula y es la autoridad)
  const effective = useMemo(() => {
    const n = (s: string) => Number(s.replace(",", "."));
    if (mode === "manual") return n(rate) > 0 ? rate.replace(",", ".") : null;
    if (n(ref) > 0 && Number.isFinite(n(margin))) return (n(ref) * (1 - n(margin) / 100)).toFixed(8);
    return null;
  }, [mode, rate, ref, margin]);

  const scenarios = ["100", "500", "1000"].map((amt) => {
    if (!effective || !fee) return { amt, text: "—" };
    try {
      const q = computeQuote(amt, effective, fee);
      return { amt, text: `${formatMoney(q.feeAmount, currency)} comisión → ${formatMoney(q.receiveAmount, payout)}` };
    } catch {
      return { amt, text: "Fuera de límites" };
    }
  });

  if (!canCreate) return <p className="text-sm text-muted-foreground">Tu rol no permite crear tasas.</p>;

  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" noValidate>
      <div className="sm:col-span-2"><Feedback state={state} /></div>
      <div className="space-y-2">
        <Label htmlFor="rate-currency">Moneda</Label>
        <NativeSelect id="rate-currency" name="currency" value={currency} onChange={(ev) => { setCurrency(ev.target.value as "EUR" | "USD" | "CAD"); setFeeId(""); }}>
          <option>EUR</option><option>USD</option>
        </NativeSelect>
      </div>
      <div className="space-y-2">
        <Label htmlFor="rate-payout">Recibe en</Label>
        <NativeSelect id="rate-payout" name="payoutCurrency" value={payout} onChange={(ev) => { setPayout(ev.target.value as "VES" | "USDT"); setFeeId(""); }}>
          <option value="VES">VES (bolívares)</option><option value="USDT">USDT</option>
        </NativeSelect>
      </div>
      <div className="space-y-2">
        <Label htmlFor="rate-mode">Método</Label>
        <NativeSelect id="rate-mode" name="mode" value={mode} onChange={(ev) => setMode(ev.target.value)}>
          <option value="margin">Referencia − margen</option>
          <option value="manual">Tasa manual</option>
        </NativeSelect>
      </div>
      <div className="space-y-2">
        <Label htmlFor="rate-source">Fuente de referencia</Label>
        <NativeSelect id="rate-source" name="referenceSource" defaultValue={v.referenceSource ?? ""}>
          <option value="">Sin fuente</option>
          {sources.filter((s) => s.base === currency || s.base === "USDT").map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </NativeSelect>
      </div>
      <div className="space-y-2">
        <Label htmlFor="rate-ref">Tasa de referencia ({payout}){mode === "manual" && " · opcional"}</Label>
        <Input id="rate-ref" name="referenceRate" inputMode="decimal" value={ref} onChange={(ev) => setRef(ev.target.value)} aria-invalid={Boolean(e.referenceRate)} />
        <FieldError id="rate-ref" message={e.referenceRate} />
      </div>
      {mode === "margin" ? (
        <div className="space-y-2">
          <Label htmlFor="rate-margin">Margen APRADA (%)</Label>
          <Input id="rate-margin" name="margin" inputMode="decimal" value={margin} onChange={(ev) => setMargin(ev.target.value)} aria-invalid={Boolean(e.margin)} />
          <FieldError id="rate-margin" message={e.margin} />
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="rate-rate">Tasa APRADA ({payout} por {currency})</Label>
          <Input id="rate-rate" name="rate" inputMode="decimal" value={rate} onChange={(ev) => setRate(ev.target.value)} aria-invalid={Boolean(e.rate)} />
          <FieldError id="rate-rate" message={e.rate} />
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="rate-fee">Comisión</Label>
        <NativeSelect id="rate-fee" name="feeId" value={fee?.id ?? ""} onChange={(ev) => setFeeId(ev.target.value)} aria-invalid={Boolean(e.feeId)}>
          {currencyFees.length === 0 && <option value="">Crea primero una comisión {currency} → {payout}</option>}
          {currencyFees.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </NativeSelect>
        <FieldError id="rate-fee" message={e.feeId} />
      </div>
      <TextField id="rate-notes" name="notes" label="Notas internas (opcional)" defaultValue={v.notes ?? ""} className="sm:col-span-2" />
      <div className="rounded-lg border bg-navy-50/60 p-3 text-sm sm:col-span-2" data-testid="rate-scenarios">
        <p className="mb-2 font-medium">Escenarios {effective ? `· 1 ${currency} = ${formatRate(effective)} ${payout}` : ""}</p>
        <ul className="space-y-1 tabular">
          {scenarios.map((s) => <li key={s.amt} className="flex justify-between gap-3"><span>{formatMoney(s.amt, currency)}</span><span>{s.text}</span></li>)}
        </ul>
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending || !fee}>{pending ? <Loader2 className="animate-spin" /> : <Plus />}Crear tasa en borrador</Button>
        <p className="mt-2 text-xs text-muted-foreground">Una tasa nunca se activa sola: requiere activación o programación por un administrador con permiso.</p>
      </div>
    </form>
  );
}

export function RateDecision({ rateId, status, defaultAt }: { rateId: string; status: string; defaultAt: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(rateDecisionAction, {});
  const [mode, setMode] = useState<"none" | "schedule" | "deactivate">("none");
  if (state.ok) return <span className="text-xs text-success">{state.ok}</span>;
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <input type="hidden" name="rateId" value={rateId} />
      {state.error && <p className="max-w-64 text-right text-xs text-destructive">{state.error}</p>}
      {state.data?.needsAck && (
        <label className="flex items-center gap-2 text-xs"><Checkbox name="acknowledge" />Confirmo la desviación</label>
      )}
      {mode === "schedule" && <Input type="datetime-local" name="at" defaultValue={defaultAt} className="h-8 w-48 text-xs" aria-label="Hora de Madrid" />}
      {mode === "deactivate" && <Input name="reason" placeholder="Motivo" className="h-8 w-48 text-xs" aria-label="Motivo" />}
      <div className="flex flex-wrap justify-end gap-1">
        {(status === "draft" || status === "scheduled") && mode === "none" && (
          <Button size="sm" name="intent" value="activate" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Play />}Activar</Button>
        )}
        {status === "draft" && (mode === "schedule" ? (
          <Button key="schedule-submit" size="sm" variant="secondary" name="intent" value="schedule" disabled={pending}><CalendarClock />Programar</Button>
        ) : mode === "none" && (
          <Button key="schedule-open" size="sm" variant="outline" type="button" onClick={() => setMode("schedule")}><CalendarClock />Programar</Button>
        ))}
        {(status === "draft" || status === "scheduled" || status === "active") && (mode === "deactivate" ? (
          <Button key="deactivate-submit" size="sm" variant="destructive" name="intent" value="deactivate" disabled={pending}><PowerOff />Desactivar</Button>
        ) : mode === "none" && (
          <Button key="deactivate-open" size="sm" variant="ghost" type="button" onClick={() => setMode("deactivate")}><PowerOff />{status === "active" ? "Desactivar" : "Descartar"}</Button>
        ))}
        {mode !== "none" && <Button size="sm" variant="ghost" type="button" onClick={() => setMode("none")}>Cancelar</Button>}
      </div>
    </form>
  );
}
