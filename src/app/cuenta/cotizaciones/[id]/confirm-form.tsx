"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Loader2, Send } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import { confirmOrderAction } from "../../operaciones/actions";

export function ConfirmOrderForm({
  quoteId,
  beneficiaries,
  selectedId,
}: {
  quoteId: string;
  beneficiaries: { id: string; label: string }[];
  selectedId?: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(confirmOrderAction, {});
  const fixed = selectedId && beneficiaries.some((b) => b.id === selectedId) ? selectedId : undefined;

  return (
    <form action={action} className="w-full space-y-4" data-testid="confirm-order-form">
      <input type="hidden" name="quoteId" value={quoteId} />
      {state.error && (
        <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>
      )}
      {fixed ? (
        <input type="hidden" name="beneficiaryId" value={fixed} />
      ) : (
        <div className="space-y-2">
          <Label htmlFor="beneficiaryId">Beneficiario</Label>
          {beneficiaries.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Aún no tienes beneficiarios. <Link className="text-navy-800 underline" href="/cuenta/beneficiarios/nuevo">Añade uno</Link> y vuelve a cotizar.
            </p>
          ) : (
            <NativeSelect id="beneficiaryId" name="beneficiaryId" defaultValue="" aria-invalid={Boolean(state.fieldErrors?.beneficiaryId)}>
              <option value="" disabled>Elige a quién envías</option>
              {beneficiaries.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </NativeSelect>
          )}
          <FieldError id="beneficiaryId" message={state.fieldErrors?.beneficiaryId} />
        </div>
      )}
      <div className="space-y-1">
        <label className="flex items-start gap-2 text-sm">
          <Checkbox name="accept" id="accept" className="mt-0.5" />
          <span>
            He revisado el importe y los datos del beneficiario. Entiendo que es un <strong>entorno de demostración</strong>:
            no se moverá dinero real.
          </span>
        </label>
        <FieldError id="accept" message={state.fieldErrors?.accept} />
      </div>
      <Button type="submit" disabled={pending || (!fixed && beneficiaries.length === 0)}>
        {pending ? <Loader2 className="animate-spin" /> : <Send />}
        Confirmar envío
      </Button>
    </form>
  );
}
