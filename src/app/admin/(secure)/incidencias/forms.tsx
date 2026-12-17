"use client";

import { useActionState } from "react";
import { Loader2, Plus, Save } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError, TextField } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import { INCIDENT_CATEGORY, INCIDENT_SEVERITY, INCIDENT_STATUS } from "@/modules/incidents/labels";
import { openIncidentAction, updateIncidentAction } from "./actions";

const textarea = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20";

export function OpenIncidentForm({ orderRef }: { orderRef?: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(openIncidentAction, {});
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form key={JSON.stringify(v)} action={action} className="grid gap-3 sm:grid-cols-2" noValidate data-testid="incident-form">
      {state.error && <Alert variant="destructive" className="sm:col-span-2"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <TextField id="in-title" name="title" label="Título" defaultValue={v.title ?? ""} error={e.title} className="sm:col-span-2" />
      <div className="space-y-2">
        <Label htmlFor="in-category">Categoría</Label>
        <NativeSelect id="in-category" name="category" defaultValue={v.category ?? "payment"}>
          {Object.entries(INCIDENT_CATEGORY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </NativeSelect>
      </div>
      <div className="space-y-2">
        <Label htmlFor="in-severity">Gravedad</Label>
        <NativeSelect id="in-severity" name="severity" defaultValue={v.severity ?? "medium"}>
          {Object.entries(INCIDENT_SEVERITY).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
        </NativeSelect>
      </div>
      <TextField id="in-order" name="orderRef" label="Operación (YU-…, opcional)" defaultValue={v.orderRef ?? orderRef ?? ""} error={e.orderRef} />
      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor="in-desc">Descripción</Label>
        <textarea id="in-desc" name="description" rows={3} defaultValue={v.description ?? ""} className={textarea} aria-invalid={Boolean(e.description)} />
        <FieldError id="in-desc" message={e.description} />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Plus />}Abrir incidencia</Button>
      </div>
    </form>
  );
}

export function UpdateIncidentForm({ id, status, staff }: { id: string; status: keyof typeof INCIDENT_STATUS; staff: { id: string; email: string }[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(updateIncidentAction, {});
  const next = status === "resolved" ? ["resolved", "closed", "investigating"] : ["open", "investigating", "resolved"];
  return (
    <form key={state.ok ?? "f"} action={action} className="space-y-3" data-testid="incident-update">
      <input type="hidden" name="incidentId" value={id} />
      {state.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      {state.ok && <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="up-status">Estado</Label>
          <NativeSelect id="up-status" name="status" defaultValue={status}>
            {next.map((s) => <option key={s} value={s}>{INCIDENT_STATUS[s as keyof typeof INCIDENT_STATUS].label}</option>)}
          </NativeSelect>
        </div>
        <div className="space-y-2">
          <Label htmlFor="up-assign">Asignar a</Label>
          <NativeSelect id="up-assign" name="assignTo" defaultValue="">
            <option value="">Sin cambios</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.email}</option>)}
          </NativeSelect>
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="up-note">Nota {status !== "resolved" && "(obligatoria para resolver: explica la solución)"}</Label>
        <textarea id="up-note" name="note" rows={3} className={textarea} />
      </div>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}Guardar</Button>
    </form>
  );
}
