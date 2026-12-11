"use client";

import { useActionState } from "react";
import { CreditCard, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/components/form/action-state";
import { payWithCardAction } from "../actions";

/** Abre Stripe Checkout. El importe lo fija el servidor a partir de la operación. */
export function PayWithCardForm({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(payWithCardAction, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="orderId" value={orderId} />
      {state.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <Button type="submit" disabled={pending} data-testid="pay-card">
        {pending ? <Loader2 className="animate-spin" /> : <CreditCard />}Pagar con tarjeta
      </Button>
    </form>
  );
}
