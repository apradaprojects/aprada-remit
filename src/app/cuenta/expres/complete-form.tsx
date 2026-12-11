"use client";

import { useActionState } from "react";
import { Loader2, UserCheck } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import { completeRegistrationAction } from "./actions";

export function CompleteRegistrationForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(completeRegistrationAction, {});
  if (state.ok) return <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>;
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" noValidate data-testid="complete-registration">
      {state.error && <Alert variant="destructive" className="sm:col-span-2"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <TextField id="addressLine1" name="addressLine1" label="Dirección" autoComplete="address-line1" defaultValue={state.values?.addressLine1} error={e.addressLine1} className="sm:col-span-2" />
      <TextField id="city" name="city" label="Ciudad" autoComplete="address-level2" defaultValue={state.values?.city} error={e.city} />
      <TextField id="postalCode" name="postalCode" label="Código postal" autoComplete="postal-code" defaultValue={state.values?.postalCode} error={e.postalCode} />
      <TextField id="password" name="password" type="password" label="Contraseña" autoComplete="new-password" error={e.password} />
      <TextField id="confirm" name="confirm" type="password" label="Repite la contraseña" autoComplete="new-password" error={e.confirm} />
      <div className="sm:col-span-2">
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <UserCheck />}Completar registro</Button>
      </div>
    </form>
  );
}
