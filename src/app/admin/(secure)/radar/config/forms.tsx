"use client";

import { useActionState, useState } from "react";
import { Loader2, Save } from "lucide-react";
import type { ActionState } from "@/components/form/action-state";
import { FieldError, TextField } from "@/components/form/field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { saveMarketAction, saveRuleAction, saveThresholdsAction } from "../actions";
import { Feedback } from "../forms";

type Values = Record<string, string | number | boolean | null | undefined>;

function useForm(action: (s: ActionState, f: FormData) => Promise<ActionState>, initial: Values) {
  const [state, run, pending] = useActionState<ActionState, FormData>(action, {});
  const value = (k: string, fallback = "") => state.values?.[k] ?? (initial[k] == null ? fallback : String(initial[k]));
  return { state, run, pending, value, errors: state.fieldErrors ?? {} };
}

function Select({ id, label, name, options, defaultValue, error, onChange, disabled }: {
  id: string; label: string; name: string; options: [string, string][]; defaultValue: string; error?: string;
  onChange?: (v: string) => void; disabled?: boolean;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} name={name} defaultValue={defaultValue} disabled={disabled} onChange={(e) => onChange?.(e.target.value)}>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </NativeSelect>
      <FieldError id={id} message={error} />
    </div>
  );
}

const Submit = ({ pending, children }: { pending: boolean; children: React.ReactNode }) => (
  <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}{children}</Button>
);

export function MarketForm({ market }: { market?: Values }) {
  const { state, run, pending, value, errors } = useForm(saveMarketAction, market ?? {});
  const id = String(market?.id ?? "new");
  const field = (name: string, label: string, fallback: string, locked = false) => (
    <TextField id={`m-${id}-${name}`} name={name} label={label} defaultValue={value(name, fallback)} error={errors[name]} readOnly={locked} />
  );
  return (
    <form action={run} className="grid gap-3 sm:grid-cols-3" noValidate>
      <div className="sm:col-span-3"><Feedback state={state} /></div>
      <input type="hidden" name="id" value={market ? id : ""} />
      {!market && (
        <>
          <Select id="m-new-platform" label="Plataforma" name="platform" defaultValue="binance" options={[["binance", "Binance"]]} />
          {field("asset", "Criptoactivo", "USDT")}
          {field("fiat", "Moneda fiat (3 letras)", "")}
          <Select id="m-new-type" label="Operación" name="trade_type" defaultValue={value("trade_type", "BUY")} options={[["BUY", "Compra (BUY)"], ["SELL", "Venta (SELL)"]]} />
          {field("payment_method", "Método de pago (opcional)", "")}
        </>
      )}
      {field("country_label", "País o mercado", "")}
      {field("min_month_orders", "Órdenes mínimas 30 d", "20")}
      <TextField id={`m-${id}-fr`} name="min_finish_rate" label="Finalización mínima (%)" defaultValue={state.values?.min_finish_rate ?? String(Math.round(Number(market?.min_finish_rate ?? 0.95) * 10000) / 100)} />
      <TextField id={`m-${id}-pr`} name="min_positive_rate" label="Valoración positiva mínima (%)" defaultValue={state.values?.min_positive_rate ?? String(Math.round(Number(market?.min_positive_rate ?? 0.95) * 10000) / 100)} />
      {field("refresh_minutes", "Consulta cada (min)", "15")}
      {field("stale_after_minutes", "Dato antiguo tras (min)", "40")}
      <label className="flex items-center gap-2 text-sm"><Checkbox name="merchants_only" defaultChecked={Boolean(market?.merchants_only)} />Solo comerciantes</label>
      <label className="flex items-center gap-2 text-sm"><Checkbox name="is_enabled" defaultChecked={market ? Boolean(market.is_enabled) : true} />Activo</label>
      <div className="sm:col-span-3"><Submit pending={pending}>Guardar mercado</Submit></div>
    </form>
  );
}

export type MarketOption = { id: number; label: string; side: "BUY" | "SELL"; fiat: string };

export function RuleForm({ rule, markets }: { rule?: Values; markets: MarketOption[] }) {
  const { state, run, pending, value, errors } = useForm(saveRuleAction, rule ?? {});
  const [kind, setKind] = useState(value("kind", "corridor"));
  const [mode, setMode] = useState(value("mode", "semiautomatic"));
  const id = String(rule?.id ?? "new");
  const field = (name: string, label: string, fallback: string, hint?: string) => (
    <TextField id={`r-${id}-${name}`} name={name} label={label} defaultValue={value(name, fallback)} error={errors[name]} hint={hint} inputMode={name === "name" ? undefined : "decimal"} />
  );
  const target = kind === "corridor" ? markets.filter((m) => m.fiat === "VES" && m.side === "SELL") : markets;
  const source = markets.filter((m) => m.side === "BUY" && ["EUR", "USD", "CAD"].includes(m.fiat));
  return (
    <form action={run} className="grid gap-3 sm:grid-cols-3" noValidate>
      <div className="sm:col-span-3"><Feedback state={state} /></div>
      <input type="hidden" name="id" value={rule ? id : ""} />
      {field("name", "Nombre", "")}
      <Select id={`r-${id}-kind`} label="Tipo" name="kind" defaultValue={kind} onChange={setKind}
        options={[["corridor", "Remesa a VES (EUR/USD/CAD)"], ["usdt_sell", "YUYO vende USDT"], ["usdt_buy", "YUYO compra USDT"]]} />
      <Select id={`r-${id}-mode`} label="Modo" name="mode" defaultValue={mode} onChange={setMode}
        options={[["semiautomatic", "Semiautomática: espera aprobación"], ["automatic", "Automática: calcula y propone"], ["manual", "Manual"]]} />
      {kind === "corridor" && (
        <Select id={`r-${id}-src`} label="Compra de USDT con" name="source_market_id" defaultValue={value("source_market_id")} options={source.map((m) => [String(m.id), m.label])} />
      )}
      <Select key={kind} id={`r-${id}-market`} label={kind === "corridor" ? "Venta de USDT en VES" : "Mercado de referencia"} name="market_id"
        defaultValue={value("market_id")} options={target.map((m) => [String(m.id), m.label])} error={errors.market_id} />
      <Select id={`r-${id}-metric`} label="Precio de referencia" name="metric" defaultValue={value("metric", "median")}
        options={[["median", "Mediana"], ["average", "Promedio"], ["best", "Mejor anuncio"]]} />
      {field("top_n", "De los N mejores anuncios", "10")}
      {field("margin_percent", "Margen (%)", "", "A favor de YUYO")}
      {field("fixed_margin", "Margen fijo", "0", "En la moneda del precio")}
      {field("adjustment", "Ajuste manual (+ / −)", "0")}
      {field("rounding_step", "Redondear a múltiplos de", "0.01")}
      <Select id={`r-${id}-round`} label="Sentido del redondeo" name="rounding_mode" defaultValue={value("rounding_mode", "house")}
        options={[["house", "A favor de YUYO"], ["nearest", "Al más cercano"]]} />
      {field("min_price", "Límite mínimo (opcional)", "")}
      {field("max_price", "Límite máximo (opcional)", "")}
      {mode === "manual" && field("manual_price", "Precio manual", "")}
      <label className="flex items-center gap-2 text-sm"><Checkbox name="is_enabled" defaultChecked={rule ? Boolean(rule.is_enabled) : true} />Activa</label>
      <div className="sm:col-span-3"><Submit pending={pending}>Guardar regla</Submit></div>
    </form>
  );
}

export function ThresholdsForm({ thresholds }: { thresholds: Values }) {
  const { state, run, pending, value } = useForm(saveThresholdsAction, thresholds);
  return (
    <form action={run} className="grid gap-3 sm:grid-cols-3" noValidate>
      <div className="sm:col-span-3"><Feedback state={state} /></div>
      <TextField id="t-price" name="price" label="Variación brusca de precio (%)" defaultValue={value("price")} />
      <TextField id="t-disp" name="dispersion" label="Diferencia entre anuncios (%)" defaultValue={value("dispersion")} />
      <TextField id="t-gap" name="gap" label="Distancia tasa YUYO / propuesta (%)" defaultValue={value("gap")} />
      <div className="sm:col-span-3"><Submit pending={pending}>Guardar umbrales</Submit></div>
    </form>
  );
}
