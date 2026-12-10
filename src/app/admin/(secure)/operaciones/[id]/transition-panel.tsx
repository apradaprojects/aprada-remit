"use client";

import { useActionState, useState } from "react";
import { Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { ActionState } from "@/components/form/action-state";
import { ACTION_LABELS, ORDER_STATUS_LABELS, REASON_REQUIRED, type OrderStatus } from "@/modules/orders/status";
import { transitionOrderAction } from "../actions";

const DANGER: OrderStatus[] = ["cancelled", "payment_rejected", "payment_not_found", "refund_pending", "under_review"];

export function TransitionPanel({ orderId, version, targets }: { orderId: string; version: number; targets: OrderStatus[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(transitionOrderAction, {});
  const [to, setTo] = useState<OrderStatus | null>(null);
  if (targets.length === 0) return <p className="text-sm text-muted-foreground">No hay acciones disponibles para tu rol en este estado.</p>;
  const needsReason = to ? REASON_REQUIRED.includes(to) : false;

  return (
    <div className="space-y-3" data-testid="transition-panel">
      {state.error && (
        <Alert variant="destructive">
          <AlertDescription>
            {state.error}
            {state.data?.code === "STALE" && <> <a href="" className="underline">Recargar</a></>}
          </AlertDescription>
        </Alert>
      )}
      {state.ok && !to && <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>}
      {!to ? (
        <div className="flex flex-wrap gap-2">
          {targets.map((t) => (
            <Button key={`pick-${t}`} type="button" size="sm" variant={DANGER.includes(t) ? "outline" : "default"} onClick={() => setTo(t)} data-target={t}>
              {ACTION_LABELS[t] ?? ORDER_STATUS_LABELS[t].es}
            </Button>
          ))}
        </div>
      ) : (
        <form action={action} onSubmit={() => setTimeout(() => setTo(null), 0)} className="space-y-3 rounded-lg border bg-navy-50/40 p-3">
          <input type="hidden" name="orderId" value={orderId} />
          <input type="hidden" name="version" value={version} />
          <input type="hidden" name="to" value={to} />
          <p className="text-sm">
            Nuevo estado: <strong>{ORDER_STATUS_LABELS[to].es}</strong>
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="reason">Motivo {needsReason ? "(obligatorio, visible para el cliente)" : "(opcional)"}</Label>
            <textarea
              id="reason"
              name="reason"
              required={needsReason}
              minLength={needsReason ? 5 : undefined}
              maxLength={500}
              rows={2}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20"
            />
          </div>
          <div className="flex gap-2">
            <Button key={`confirm-${to}`} type="submit" size="sm" disabled={pending} data-testid="confirm-transition">
              {pending && <Loader2 className="animate-spin" />}Confirmar
            </Button>
            <Button key="cancel-transition" type="button" size="sm" variant="ghost" onClick={() => setTo(null)}>Volver</Button>
          </div>
        </form>
      )}
    </div>
  );
}
