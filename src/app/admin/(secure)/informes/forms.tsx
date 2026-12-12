"use client";

import { useActionState } from "react";
import { FileText, Loader2, Mail, RefreshCw, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { ActionState } from "@/components/form/action-state";
import { generateReportAction, proposalAction, recipientsAction, sendReportAction } from "./actions";

function Feedback({ state }: { state: ActionState }) {
  if (state.error) return <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>;
  if (state.ok) return <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>;
  return null;
}

export function GenerateForm({ date, label, redirect }: { date: string; label: string; redirect?: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(generateReportAction, {});
  const router = useRouter();
  useEffect(() => {
    if (redirect && state.ok && state.data?.date) router.push(`/admin/informes/${state.data.date}`);
  }, [redirect, state, router]);
  return (
    <form action={action} className="flex flex-col items-end gap-2" data-testid="report-generate">
      <input type="hidden" name="date" value={date} />
      <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : redirect ? <FileText /> : <RefreshCw />}{label}</Button>
      {state.error && <p className="max-w-80 text-right text-xs text-destructive">{state.error}</p>}
      {state.ok && !redirect && <p className="text-xs text-emerald-700">{state.ok}</p>}
    </form>
  );
}

export function SendForm({ reportId, disabledReason }: { reportId: string; disabledReason?: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(sendReportAction, {});
  return (
    <form action={action} className="flex flex-col items-end gap-2" data-testid="report-send">
      <input type="hidden" name="reportId" value={reportId} />
      <Button type="submit" variant="secondary" disabled={pending || Boolean(disabledReason)} title={disabledReason}>
        {pending ? <Loader2 className="animate-spin" /> : <Mail />}Enviar por correo
      </Button>
      {state.error && <p className="max-w-80 text-right text-xs text-destructive">{state.error}</p>}
      {state.ok && <p className="text-xs text-emerald-700">{state.ok}</p>}
    </form>
  );
}

export function RecipientsForm({ current }: { current: string[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(recipientsAction, {});
  return (
    <form action={action} className="space-y-3" data-testid="report-recipients">
      <Feedback state={state} />
      <div className="space-y-2">
        <Label htmlFor="rep-to">Destinatarios (separados por coma, máx. 10)</Label>
        <Input id="rep-to" name="recipients" defaultValue={state.values?.recipients ?? current.join(", ")} placeholder="direccion@empresa.com" />
      </div>
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}Guardar</Button>
    </form>
  );
}

export function ProposalForm({ currency, source, margin, sources }: { currency: "EUR" | "USD" | "CAD"; source: string; margin: number; sources: { code: string; name: string }[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(proposalAction, {});
  return (
    <form action={action} className="grid items-end gap-2 sm:grid-cols-[1fr_7rem_auto]" data-testid={`proposal-${currency}`}>
      <input type="hidden" name="currency" value={currency} />
      <div className="space-y-1">
        <Label htmlFor={`prop-src-${currency}`}>Referencia {currency}/VES</Label>
        <NativeSelect id={`prop-src-${currency}`} name="source" defaultValue={state.values?.source ?? source}>
          {sources.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </NativeSelect>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`prop-m-${currency}`}>Margen %</Label>
        <Input id={`prop-m-${currency}`} name="margin" inputMode="decimal" defaultValue={state.values?.margin ?? String(margin).replace(".", ",")} />
      </div>
      <Button type="submit" variant="secondary" size="sm" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}Guardar</Button>
      {(state.error || state.ok) && <p className={`text-xs sm:col-span-3 ${state.error ? "text-destructive" : "text-emerald-700"}`}>{state.error ?? state.ok}</p>}
    </form>
  );
}
