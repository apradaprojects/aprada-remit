"use client";

import { useActionState } from "react";
import { Loader2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ROLE_LABELS, ROLES } from "@/modules/access/permissions";
import { assignRoleAction, type StaffActionState } from "./actions";

export function AssignRoleForm() {
  const [state, action, pending] = useActionState<StaffActionState, FormData>(assignRoleAction, {});
  return (
    <form action={action} className="space-y-3">
      {state.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      {state.ok && <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>}
      <div className="space-y-2">
        <Label htmlFor="email">Correo del usuario registrado</Label>
        <Input id="email" name="email" type="email" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="role">Rol</Label>
        <NativeSelect id="role" name="role" defaultValue="operations_admin">
          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </NativeSelect>
      </div>
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? <Loader2 className="animate-spin" /> : <UserPlus />}
        Asignar rol
      </Button>
      <p className="text-xs text-muted-foreground">
        La persona deberá configurar su autenticador (MFA) en su primer acceso al Back Office.
      </p>
    </form>
  );
}
