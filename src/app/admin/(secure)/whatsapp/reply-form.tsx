"use client";

import { useActionState, useEffect, useRef } from "react";
import { Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/components/form/action-state";
import { agentReplyAction } from "./actions";

export function AgentReplyForm({ handoffId }: { handoffId: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(agentReplyAction, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state.ok]);
  return (
    <form ref={ref} action={action} className="space-y-2" data-testid="agent-reply-form">
      <input type="hidden" name="handoffId" value={handoffId} />
      <textarea
        name="body"
        rows={2}
        maxLength={1000}
        placeholder="Escribe la respuesta al cliente…"
        aria-label="Respuesta"
        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/20"
      />
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-destructive">{state.error ?? state.fieldErrors?.body}</p>
        <Button type="submit" size="sm" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Send />}Responder</Button>
      </div>
    </form>
  );
}
