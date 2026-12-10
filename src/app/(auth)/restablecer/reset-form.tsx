"use client";

import { useActionState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { TextField } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import { resetPasswordAction } from "../recovery-actions";

export function ResetForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(resetPasswordAction, {});
  const e = state.fieldErrors ?? {};
  return (
    <Card>
      <CardContent>
        <form action={action} className="space-y-4" noValidate>
          {state.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
          <TextField id="password" type="password" label="Nueva contraseña" autoComplete="new-password" error={e.password}
            hint="Mínimo 10 caracteres, con mayúscula, minúscula y número." />
          <TextField id="confirm" type="password" label="Repite la contraseña" autoComplete="new-password" error={e.confirm} />
          <Button type="submit" className="w-full" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <KeyRound />}Guardar contraseña</Button>
        </form>
      </CardContent>
    </Card>
  );
}
