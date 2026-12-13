"use client";

import { useActionState } from "react";
import { Check, Loader2, RefreshCw, X } from "lucide-react";
import type { ActionState } from "@/components/form/action-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { decideProposalAction, refreshRadarAction } from "./actions";

export function Feedback({ state }: { state: ActionState }) {
  if (state.error) return <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>;
  if (state.ok) return <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>;
  return null;
}

export function RefreshButton() {
  const [state, action, pending] = useActionState<ActionState>(refreshRadarAction, {});
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}Actualizar ahora</Button>
      <Feedback state={state} />
    </form>
  );
}

export function ProposalDecision({ id, corridor, fees }: { id: string; corridor: boolean; fees: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(decideProposalAction, {});
  return (
    <form action={action} className="flex min-w-64 flex-col gap-2">
      <Feedback state={state} />
      <input type="hidden" name="id" value={id} />
      {corridor && (
        <NativeSelect name="feeId" aria-label="Comisión del borrador" defaultValue={fees[0]?.id ?? ""}>
          {fees.length === 0 && <option value="">Sin comisiones para esta moneda</option>}
          {fees.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </NativeSelect>
      )}
      <Input name="note" aria-label="Nota" placeholder="Nota (opcional)" maxLength={200} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" name="intent" value="approve" disabled={pending}>
          <Check />{corridor ? "Aprobar y crear borrador" : "Aprobar"}
        </Button>
        <Button type="submit" size="sm" variant="secondary" name="intent" value="reject" disabled={pending}><X />Rechazar</Button>
      </div>
    </form>
  );
}
