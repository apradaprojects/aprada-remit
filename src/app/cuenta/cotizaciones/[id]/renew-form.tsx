"use client";

import { useActionState, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/components/form/action-state";
import { createQuoteAction } from "../../enviar/actions";

/** Renueva una cotización vencida: pide una NUEVA al servidor con la tasa vigente. */
export function RenewQuoteForm({
  currency,
  payoutCurrency,
  amount,
  beneficiaryId,
}: {
  currency: string;
  payoutCurrency: string;
  amount: string;
  beneficiaryId?: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createQuoteAction, {});
  const [key] = useState(() => crypto.randomUUID().replaceAll("-", ""));
  return (
    <form action={action} className="space-y-2">
      {state.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <input type="hidden" name="currency" value={currency} />
      <input type="hidden" name="payoutCurrency" value={payoutCurrency} />
      <input type="hidden" name="amount" value={amount} />
      <input type="hidden" name="beneficiaryId" value={beneficiaryId ?? ""} />
      <input type="hidden" name="idempotencyKey" value={key} />
      <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}Nueva cotización con la tasa actual</Button>
    </form>
  );
}
