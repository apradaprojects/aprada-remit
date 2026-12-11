"use client";

import { useActionState } from "react";
import { Eye, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/components/form/action-state";
import { revealPayoutDetailsAction } from "../actions";

const LABELS: Record<string, string> = {
  method: "Método", bank: "Banco", accountType: "Tipo de cuenta", accountNumber: "Número de cuenta",
  phone: "Teléfono Pago Móvil", holderDocument: "Documento del titular", amount: "Importe a pagar", reference: "Concepto",
  network: "Red", walletAddress: "Dirección de la wallet",
};

/** Muestra los datos completos de cobro del beneficiario. Cada consulta queda auditada. */
export function RevealPayoutDetails({ orderId }: { orderId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(revealPayoutDetailsAction, {});
  if (state.data) {
    return (
      <dl className="divide-y rounded-lg border text-sm" data-testid="payout-details">
        {Object.entries(state.data).filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 px-4 py-2">
            <dt className="text-muted-foreground">{LABELS[k] ?? k}</dt>
            <dd className="font-mono text-[13px] font-medium">{String(v)}</dd>
          </div>
        ))}
        <p className="px-4 py-2 text-xs text-muted-foreground">Consulta registrada en auditoría. No copies estos datos fuera del sistema.</p>
      </dl>
    );
  }
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="orderId" value={orderId} />
      {state.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <Eye />}Mostrar datos de pago completos
      </Button>
      <p className="text-xs text-muted-foreground">Se registrará en auditoría quién y cuándo los consultó.</p>
    </form>
  );
}
