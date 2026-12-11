"use client";

import Link from "next/link";
import { useActionState } from "react";
import { CreditCard, Landmark, Loader2, Send } from "lucide-react";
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
  payout,
  cardAvailable,
}: {
  quoteId: string;
  beneficiaries: { id: string; label: string }[];
  selectedId?: string;
  payout: "VES" | "USDT";
  cardAvailable: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(confirmOrderAction, {});
  const fixed = selectedId && beneficiaries.some((b) => b.id === selectedId) ? selectedId : undefined;

  return (
    <form action={action} className="w-full space-y-4" data-testid="confirm-order-form">
      <input type="hidden" name="quoteId" value={quoteId} />
      {state.error && (
        <Alert variant="destructive">
          <AlertDescription>
            {state.error}
            {/trimestre|verificación de identidad.*caduc/i.test(state.error) && (
              <> <Link href="/cuenta/expres" className="font-medium underline">Ver mis límites o crear una cuenta completa</Link></>
            )}
          </AlertDescription>
        </Alert>
      )}
      {fixed ? (
        <input type="hidden" name="beneficiaryId" value={fixed} />
      ) : (
        <div className="space-y-2">
          <Label htmlFor="beneficiaryId">Beneficiario</Label>
          {beneficiaries.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {payout === "USDT" ? "No tienes beneficiarios con wallet USDT. " : "Aún no tienes beneficiarios que cobren en bolívares. "}
              <Link className="text-navy-800 underline" href="/cuenta/beneficiarios/nuevo">Añade uno</Link> y vuelve a cotizar.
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
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Cómo vas a pagar</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border bg-white p-3 has-[:checked]:border-navy-900 has-[:checked]:ring-1 has-[:checked]:ring-navy-900">
            <input type="radio" name="paymentMethod" value="bank_transfer" defaultChecked className="mt-1" />
            <span>
              <span className="flex items-center gap-1.5 text-sm font-medium"><Landmark className="size-4" />Transferencia bancaria</span>
              <span className="block text-xs text-muted-foreground">Te damos la cuenta y subes el comprobante.</span>
            </span>
          </label>
          <label className={`flex items-start gap-3 rounded-lg border bg-white p-3 has-[:checked]:border-navy-900 has-[:checked]:ring-1 has-[:checked]:ring-navy-900 ${cardAvailable ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}>
            <input type="radio" name="paymentMethod" value="card" disabled={!cardAvailable} className="mt-1" />
            <span>
              <span className="flex items-center gap-1.5 text-sm font-medium"><CreditCard className="size-4" />Tarjeta (Stripe)</span>
              <span className="block text-xs text-muted-foreground">
                {cardAvailable ? "Pago seguro en la página de Stripe. Sin recargo." : "No disponible en este momento."}
              </span>
            </span>
          </label>
        </div>
        <FieldError id="paymentMethod" message={state.fieldErrors?.paymentMethod} />
      </fieldset>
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
