"use client";

import { useActionState } from "react";
import { Loader2, Plus, Save } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError, TextField } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import { recordObservationAction, updateSourceAction } from "./actions";

function Feedback({ state }: { state: ActionState }) {
  if (state.error) return <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>;
  if (state.ok) return <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>;
  return null;
}

export type SourceOption = { code: string; name: string; pair: string; automated: boolean };

export function ObservationForm({ sources, defaultAt, fixedSource }: { sources: SourceOption[]; defaultAt: string; fixedSource?: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(recordObservationAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  return (
    <form key={state.ok ?? JSON.stringify(v)} action={action} className="grid gap-3 sm:grid-cols-2" noValidate data-testid="fx-observation-form">
      <div className="sm:col-span-2"><Feedback state={state} /></div>
      {fixedSource ? (
        <input type="hidden" name="source" value={fixedSource} />
      ) : (
        <div className="space-y-2">
          <Label htmlFor="fx-source">Fuente</Label>
          <NativeSelect id="fx-source" name="source" defaultValue={v.source ?? ""} aria-invalid={Boolean(e.source)}>
            <option value="">Elige…</option>
            {sources.map((s) => <option key={s.code} value={s.code}>{s.name} · {s.pair}{s.automated ? " (automática)" : ""}</option>)}
          </NativeSelect>
          <FieldError id="fx-source" message={e.source} />
        </div>
      )}
      <TextField id="fx-value" name="value" label="Valor (unidades de la moneda cotizada)" inputMode="decimal" defaultValue={v.value ?? ""} error={e.value} />
      <TextField id="fx-at" name="observedAt" label="Fecha y hora del dato (Madrid)" type="datetime-local" defaultValue={v.observedAt ?? defaultAt} error={e.observedAt} />
      <TextField id="fx-note" name="note" label="Nota u origen (obligatoria en fuentes automáticas)" defaultValue={v.note ?? ""} error={e.note} />
      {state.data?.needsAck && (
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox name="acknowledge" />Confirmo que el salto respecto al último dato es correcto</label>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Plus />}Registrar dato</Button>
      </div>
    </form>
  );
}

export function SourceConfigForm({ s }: {
  s: { code: string; is_enabled: boolean; terms_verified: boolean; refresh_interval_minutes: number; stale_after_minutes: number; reliability_score: number; notes: string | null; automated: boolean };
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(updateSourceAction, {});
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-3" noValidate data-testid="fx-source-form">
      <input type="hidden" name="code" value={s.code} />
      <div className="sm:col-span-3"><Feedback state={state} /></div>
      <label className="flex items-center gap-2 text-sm"><Checkbox name="enabled" defaultChecked={s.is_enabled} />Fuente habilitada</label>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <Checkbox name="termsVerified" defaultChecked={s.terms_verified} />
        Términos de uso verificados {s.automated ? "(necesario para la consulta automática)" : ""}
      </label>
      <TextField id="src-refresh" name="refresh" label="Consulta cada (min)" inputMode="numeric" defaultValue={v.refresh ?? String(s.refresh_interval_minutes)} error={e.refresh} />
      <TextField id="src-stale" name="stale" label="Dato antiguo tras (min)" inputMode="numeric" defaultValue={v.stale ?? String(s.stale_after_minutes)} error={e.stale} />
      <TextField id="src-rel" name="reliability" label="Fiabilidad (%)" inputMode="numeric" defaultValue={v.reliability ?? String(Math.round(s.reliability_score * 100))} error={e.reliability} />
      <TextField id="src-notes" name="notes" label="Notas" defaultValue={v.notes ?? s.notes ?? ""} error={e.notes} className="sm:col-span-3" />
      <div className="sm:col-span-3">
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}Guardar configuración</Button>
      </div>
    </form>
  );
}
