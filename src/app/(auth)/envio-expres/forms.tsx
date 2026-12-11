"use client";

import { useActionState } from "react";
import { KeyRound, Loader2, Mail, Send } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError, TextField } from "@/components/form/field";
import { RESIDENCE_COUNTRIES } from "@/lib/countries";
import { expressLoginAction, resendCodeAction, startExpressAction, verifyCodeAction, type ExpressState } from "./actions";

export function StartForm() {
  const [state, action, pending] = useActionState<ExpressState, FormData>(startExpressAction, {});
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" noValidate data-testid="express-start">
      {state.error && <Alert variant="destructive" className="sm:col-span-2"><AlertDescription>{state.error}</AlertDescription></Alert>}
      <TextField id="firstName" name="firstName" label="Nombre" autoComplete="given-name" defaultValue={v.firstName} error={e.firstName} />
      <TextField id="lastName" name="lastName" label="Apellidos" autoComplete="family-name" defaultValue={v.lastName} error={e.lastName} />
      <TextField id="email" name="email" type="email" label="Email (te enviamos un código)" autoComplete="email" defaultValue={v.email} error={e.email} className="sm:col-span-2" />
      <TextField id="phone" name="phone" type="tel" label="Teléfono" placeholder="+34 600 000 000" autoComplete="tel" defaultValue={v.phone} error={e.phone} />
      <div className="space-y-2">
        <Label htmlFor="country">País de residencia</Label>
        <NativeSelect id="country" name="country" defaultValue={v.country || "ES"}>
          {RESIDENCE_COUNTRIES.map(([c, es]) => <option key={c} value={c}>{es}</option>)}
        </NativeSelect>
        <FieldError id="country" message={e.country} />
      </div>
      <div className="space-y-2 sm:col-span-2">
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox name="acceptTerms" className="mt-0.5" aria-invalid={Boolean(e.acceptTerms)} />
          <span>Acepto las <a href="/legal#terminos" target="_blank" className="underline">condiciones del servicio</a>.</span>
        </label>
        <FieldError id="acceptTerms" message={e.acceptTerms} />
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox name="acceptPrivacy" className="mt-0.5" aria-invalid={Boolean(e.acceptPrivacy)} />
          <span>He leído el aviso de privacidad del envío exprés y la <a href="/legal#privacidad" target="_blank" className="underline">política de privacidad</a>.</span>
        </label>
        <FieldError id="acceptPrivacy" message={e.acceptPrivacy} />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" size="lg" className="w-full" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Mail />}Recibir código por email</Button>
      </div>
    </form>
  );
}

export function ExpressLoginForm() {
  const [state, action, pending] = useActionState<ExpressState, FormData>(expressLoginAction, {});
  return (
    <form action={action} className="flex flex-col gap-2 sm:flex-row sm:items-end" noValidate data-testid="express-login">
      <TextField id="login-email" name="email" type="email" label="Email" autoComplete="email" defaultValue={state.values?.email} error={state.fieldErrors?.email ?? state.error} className="flex-1" />
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <KeyRound />}Entrar con código</Button>
    </form>
  );
}

export function CodeForm() {
  const [state, action, pending] = useActionState<ExpressState, FormData>(verifyCodeAction, {});
  const [resent, resend, resending] = useActionState<ExpressState, FormData>(resendCodeAction, {});
  return (
    <div className="space-y-4">
      <form action={action} className="space-y-3" noValidate data-testid="express-code">
        {state.error && <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>}
        <TextField id="code" name="code" label="Código de 6 cifras" inputMode="numeric" autoComplete="one-time-code" maxLength={10}
          className="[&_input]:text-center [&_input]:text-2xl [&_input]:tracking-[0.4em]" error={state.fieldErrors?.code} autoFocus />
        <Button type="submit" size="lg" className="w-full" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Send />}Continuar</Button>
      </form>
      <form action={resend} className="text-center text-sm">
        {resent.error && <p className="text-destructive">{resent.error}</p>}
        {resent.values?.resent && <p className="text-success">Si el correo es correcto, te hemos enviado un código nuevo.</p>}
        <Button type="submit" variant="link" disabled={resending}>¿No te llega? Enviar otro código</Button>
      </form>
    </div>
  );
}
