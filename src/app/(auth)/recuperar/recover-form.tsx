"use client";

import { useActionState } from "react";
import { Loader2, Mail } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { TextField } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import { requestRecoveryAction } from "../recovery-actions";

export function RecoverForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(requestRecoveryAction, {});
  if (state.ok) return <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>;
  return (
    <Card>
      <CardContent>
        <form action={action} className="space-y-4" noValidate>
          <TextField id="email" type="email" label="Correo electrónico" autoComplete="email" defaultValue={state.values?.email} error={state.fieldErrors?.email} />
          <Button type="submit" className="w-full" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Mail />}Enviar enlace</Button>
        </form>
      </CardContent>
    </Card>
  );
}
