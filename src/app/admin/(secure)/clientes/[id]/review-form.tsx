"use client";

import { useActionState } from "react";
import { Check, Eye, Loader2, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ActionState } from "@/components/form/action-state";
import { reviewIdentityAction } from "../actions";

export function ReviewForm({ verificationId, status }: { verificationId: string; status: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reviewIdentityAction, {});
  if (state.ok) return <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>;
  return (
    <form action={action} className="space-y-3">
      {state.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <input type="hidden" name="verificationId" value={verificationId} />
      <div className="space-y-2">
        <Label htmlFor="reason">Motivo (obligatorio para rechazar; se muestra al cliente)</Label>
        <Input id="reason" name="reason" maxLength={300} placeholder="p. ej. La foto del documento no es legible" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button name="decision" value="approve" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Check />}Aprobar</Button>
        <Button name="decision" value="reject" variant="destructive" disabled={pending}><X />Rechazar</Button>
        {status === "pending" && <Button name="decision" value="start_review" variant="outline" disabled={pending}><Eye />Marcar en revisión</Button>}
      </div>
    </form>
  );
}
