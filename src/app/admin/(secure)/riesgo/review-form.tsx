"use client";

import { useActionState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { ActionState } from "@/components/form/action-state";
import { reviewRiskAction } from "./actions";

export function RiskReviewForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reviewRiskAction, {});
  return (
    <form action={action} className="flex flex-col items-end gap-1" data-testid="risk-review">
      <input type="hidden" name="id" value={id} />
      <Input name="note" placeholder="Motivo de la revisión" defaultValue={state.values?.note ?? ""} className="h-8 w-52 text-xs" aria-label="Motivo de la revisión" />
      <label className="flex items-center gap-2 text-xs"><Checkbox name="incident" />Abrir incidencia de fraude</label>
      {state.error && <p className="max-w-64 text-right text-xs text-destructive">{state.error}</p>}
      <div className="flex gap-1">
        <Button key="dismiss" size="sm" variant="outline" name="decision" value="dismissed" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Check />}Descartar</Button>
        <Button key="confirm" size="sm" variant="destructive" name="decision" value="confirmed" disabled={pending}><X />Confirmar</Button>
      </div>
    </form>
  );
}
