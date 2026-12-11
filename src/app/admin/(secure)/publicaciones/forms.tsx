"use client";

import { useActionState, useState } from "react";
import { Ban, Check, Copy, Loader2, Plus, Send } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { TextField } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import { createPublicationAction, publicationStatusAction } from "./actions";

export function CreatePublicationForm({ indicators, hasCommercial }: { indicators: { code: string; label: string; fresh: boolean }[]; hasCommercial: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createPublicationAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  return (
    <form key={state.ok ?? "form"} action={action} className="space-y-4" data-testid="publication-form">
      {state.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      {state.ok && <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>}
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
        <TextField id="pub-title" name="title" label="Título" defaultValue={v.title ?? "Tasas de hoy · APRADA REMIT"} />
        <div className="space-y-2">
          <Label htmlFor="pub-hours">Vigencia</Label>
          <NativeSelect id="pub-hours" name="hours" defaultValue={v.hours ?? "12"}>
            {[1, 6, 12, 24, 48, 72].map((h) => <option key={h} value={h}>{h} h</option>)}
          </NativeSelect>
        </div>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Contenido</legend>
        <label className={`flex items-center gap-2 text-sm ${hasCommercial ? "" : "text-muted-foreground"}`}>
          <Checkbox name="commercial" defaultChecked={hasCommercial} disabled={!hasCommercial} />Tasas APRADA activas{hasCommercial ? "" : " (no hay tasas activas)"}
        </label>
        <div className="grid gap-1 sm:grid-cols-2">
          {indicators.map((i) => (
            <label key={i.code} className={`flex items-center gap-2 text-sm ${i.fresh ? "" : "text-muted-foreground"}`}>
              <Checkbox name="indicators" value={i.code} disabled={!i.fresh} />{i.label}{i.fresh ? "" : " (sin dato actual)"}
            </label>
          ))}
        </div>
      </fieldset>
      <TextField id="pub-note" name="note" label="Nota (opcional, máx. 280)" defaultValue={v.note ?? ""} />
      <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Plus />}Preparar borrador</Button>
    </form>
  );
}

export function PublicationActions({ id, status }: { id: string; status: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(publicationStatusAction, {});
  const [disabling, setDisabling] = useState(false);
  return (
    <form action={action} className="flex flex-col items-end gap-1" data-testid={`publication-actions-${status}`}>
      <input type="hidden" name="id" value={id} />
      {state.error && <p className="max-w-64 text-right text-xs text-destructive">{state.error}</p>}
      {disabling && <Input name="reason" placeholder="Motivo" className="h-8 w-48 text-xs" aria-label="Motivo de la desactivación" />}
      <div className="flex flex-wrap justify-end gap-1">
        {status === "draft" && <Button key="approve" size="sm" name="intent" value="approve" disabled={pending}><Check />Aprobar</Button>}
        {status === "approved" && <Button key="activate" size="sm" name="intent" value="activate" disabled={pending}><Send />Publicar</Button>}
        {["draft", "approved", "active"].includes(status) && (disabling
          ? <Button key="disable-confirm" size="sm" variant="destructive" name="intent" value="disable" disabled={pending}><Ban />Confirmar</Button>
          : <Button key="disable-open" size="sm" variant="outline" type="button" onClick={() => setDisabling(true)}><Ban />Desactivar</Button>)}
      </div>
    </form>
  );
}

export function ShareLinks({ url, text }: { url: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap gap-1">
      <Button size="sm" variant="outline" type="button" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>
        {copied ? <Check /> : <Copy />}{copied ? "Copiado" : "Copiar enlace"}
      </Button>
      <Button size="sm" variant="outline" asChild>
        <a href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
      </Button>
    </div>
  );
}
