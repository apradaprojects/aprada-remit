"use client";

import { useActionState } from "react";
import { Loader2, Save } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError, TextField } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import { DOCUMENT_COUNTRIES, PROFILE_DOCUMENT_TYPES, RESIDENCE_COUNTRIES } from "@/lib/countries";
import { updateIdentityAction, updateProfileAction } from "./actions";

type Profile = Record<string, string | null>;

function Feedback({ state }: { state: ActionState }) {
  if (state.error) return <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>;
  if (state.ok) return <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>;
  return null;
}

export function ProfileForm({ profile, nameLocked }: { profile: Profile; nameLocked: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(updateProfileAction, {});
  const v = { ...profile, ...state.values };
  const e = state.fieldErrors ?? {};
  return (
    <form key={JSON.stringify(state.values ?? {})} action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
      <div className="sm:col-span-2"><Feedback state={state} /></div>
      <TextField id="firstName" label="Nombre" defaultValue={v.firstName ?? ""} error={e.firstName} readOnly={nameLocked} autoComplete="given-name" />
      <TextField id="lastName" label="Apellidos" defaultValue={v.lastName ?? ""} error={e.lastName} readOnly={nameLocked} autoComplete="family-name"
        hint={nameLocked ? "Verificado: para cambiarlo contacta con soporte." : undefined} />
      <TextField id="phone" label="Teléfono" type="tel" defaultValue={v.phone ?? ""} error={e.phone} placeholder="+34600111222" autoComplete="tel" />
      <div className="space-y-2">
        <Label htmlFor="country">País de residencia</Label>
        <NativeSelect id="country" name="country" defaultValue={v.country ?? "ES"} aria-invalid={Boolean(e.country)}>
          {RESIDENCE_COUNTRIES.map(([code, es]) => <option key={code} value={code}>{es}</option>)}
        </NativeSelect>
        <FieldError id="country" message={e.country} />
      </div>
      <TextField id="addressLine1" label="Dirección" defaultValue={v.addressLine1 ?? ""} error={e.addressLine1} className="sm:col-span-2" autoComplete="address-line1" />
      <TextField id="addressLine2" label="Piso, puerta (opcional)" defaultValue={v.addressLine2 ?? ""} error={e.addressLine2} className="sm:col-span-2" autoComplete="address-line2" />
      <TextField id="city" label="Ciudad" defaultValue={v.city ?? ""} error={e.city} autoComplete="address-level2" />
      <TextField id="postalCode" label="Código postal" defaultValue={v.postalCode ?? ""} error={e.postalCode} autoComplete="postal-code" />
      <TextField id="region" label="Provincia / estado (opcional)" defaultValue={v.region ?? ""} error={e.region} autoComplete="address-level1" />
      <div className="flex items-end sm:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}Guardar perfil</Button>
      </div>
    </form>
  );
}

export function IdentityForm({ profile, documentMask }: { profile: Profile; documentMask: string | null }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(updateIdentityAction, {});
  const v = { ...profile, ...state.values };
  const e = state.fieldErrors ?? {};
  return (
    <form key={JSON.stringify(state.values ?? {})} action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
      <div className="sm:col-span-2"><Feedback state={state} /></div>
      <div className="space-y-2">
        <Label htmlFor="documentType">Tipo de documento</Label>
        <NativeSelect id="documentType" name="documentType" defaultValue={v.documentType ?? "passport"}>
          {Object.entries(PROFILE_DOCUMENT_TYPES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </NativeSelect>
      </div>
      <div className="space-y-2">
        <Label htmlFor="documentCountry">País emisor</Label>
        <NativeSelect id="documentCountry" name="documentCountry" defaultValue={v.documentCountry ?? "ES"}>
          {DOCUMENT_COUNTRIES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </NativeSelect>
      </div>
      <TextField id="documentNumber" label="Número de documento" error={e.documentNumber} autoComplete="off"
        hint={documentMask ? `Guardado: ${documentMask}. Escríbelo de nuevo para cambiarlo.` : "Se guarda cifrado."} />
      <TextField id="dateOfBirth" label="Fecha de nacimiento" type="date" defaultValue={v.dateOfBirth ?? ""} error={e.dateOfBirth} autoComplete="bday" />
      <div className="sm:col-span-2">
        <Button type="submit" variant="secondary" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}Guardar identidad</Button>
      </div>
    </form>
  );
}
