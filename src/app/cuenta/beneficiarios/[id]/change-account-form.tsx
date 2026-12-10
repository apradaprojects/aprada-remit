"use client";

import { useActionState, useState } from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldError } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import { changeAccountAction } from "../actions";
import { PayoutFields, type Bank } from "../payout-fields";

/**
 * Cambio de cuenta con doble confirmación: (1) abrir el formulario de cambio con aviso,
 * (2) marcar la confirmación expresa antes de enviar. El servidor exige ambas.
 */
export function ChangeAccountForm({ beneficiaryId, banks }: { beneficiaryId: string; banks: Bank[] }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionState, FormData>(changeAccountAction, {});
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};

  if (state.ok) return <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>;
  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)}>
        <RefreshCw />Cambiar cuenta de cobro
      </Button>
    );
  }
  return (
    <form key={JSON.stringify(v)} action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
      <Alert variant="warning" className="sm:col-span-2">
        <AlertTriangle />
        <AlertTitle>Cambio de datos bancarios</AlertTitle>
        <AlertDescription>
          Los envíos ya creados mantienen la cuenta anterior. Si alguien te ha pedido cambiar la cuenta por mensaje, verifica primero con el beneficiario: es un fraude habitual.
        </AlertDescription>
      </Alert>
      {state.error && <Alert variant="destructive" className="sm:col-span-2"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <input type="hidden" name="beneficiaryId" value={beneficiaryId} />
      <PayoutFields banks={banks} values={v} errors={e} />
      <div className="space-y-1 sm:col-span-2">
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox name="confirmed" aria-invalid={Boolean(e.confirmed)} className="mt-0.5" />
          <span>Confirmo el cambio: los próximos envíos a este beneficiario irán a la nueva cuenta.</span>
        </label>
        <FieldError id="confirmed" message={e.confirmed} />
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />}Confirmar cambio</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
      </div>
    </form>
  );
}
