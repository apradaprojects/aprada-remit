"use client";

import { useActionState, useState } from "react";
import { Loader2, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/components/form/action-state";
import { cancelOrderAction } from "../actions";

export function CancelOrderForm({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(cancelOrderAction, {});
  const [confirming, setConfirming] = useState(false);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="orderId" value={orderId} />
      {state.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">¿Cancelar esta operación?</span>
          <Button key="confirm" type="submit" variant="destructive" size="sm" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}Sí, cancelar
          </Button>
          <Button key="back" type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>No</Button>
        </div>
      ) : (
        <Button key="start" type="button" variant="ghost" onClick={() => setConfirming(true)}><X />Cancelar operación</Button>
      )}
    </form>
  );
}
