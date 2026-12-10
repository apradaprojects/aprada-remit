"use client";

import { useActionState } from "react";
import { Loader2, UserPlus } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError, TextField } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import { VE_DOCUMENT_LABELS, VE_DOCUMENT_TYPES } from "@/modules/beneficiaries/validation";
import { createBeneficiaryAction } from "../actions";
import { PayoutFields, type Bank } from "../payout-fields";

export function BeneficiaryForm({ banks }: { banks: Bank[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createBeneficiaryAction, {});
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form key={JSON.stringify(v)} action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
      {state.error && <Alert variant="destructive" className="sm:col-span-2"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <h2 className="text-sm font-semibold text-navy-950 sm:col-span-2">Titular en Venezuela</h2>
      <TextField id="firstName" label="Nombre" defaultValue={v.firstName} error={e.firstName} />
      <TextField id="lastName" label="Apellidos" defaultValue={v.lastName} error={e.lastName} />
      <div className="space-y-2">
        <Label htmlFor="documentType">Documento</Label>
        <NativeSelect id="documentType" name="documentType" defaultValue={v.documentType ?? "V"}>
          {VE_DOCUMENT_TYPES.map((d) => <option key={d} value={d}>{VE_DOCUMENT_LABELS[d]}</option>)}
        </NativeSelect>
      </div>
      <TextField id="documentNumber" label="Número de cédula / RIF" inputMode="numeric" autoComplete="off" defaultValue={v.documentNumber} error={e.documentNumber}
        hint="El titular de la cuenta debe ser esta persona." />
      <TextField id="alias" label="Alias (opcional)" placeholder="Mamá, Hermano…" defaultValue={v.alias} error={e.alias} className="sm:col-span-2" />
      <h2 className="mt-2 text-sm font-semibold text-navy-950 sm:col-span-2">Cuenta de cobro</h2>
      <PayoutFields banks={banks} values={v} errors={e} />
      <div className="space-y-1 sm:col-span-2">
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox name="confirmed" aria-invalid={Boolean(e.confirmed)} className="mt-0.5" />
          <span>He revisado los datos: el titular y la cuenta son correctos. Un error puede hacer que el dinero no llegue.</span>
        </label>
        <FieldError id="confirmed" message={e.confirmed} />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <UserPlus />}Guardar beneficiario</Button>
      </div>
    </form>
  );
}
