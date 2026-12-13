"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect } from "@/components/ui/native-select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { registerAction, type FormState } from "../actions";
import type { Dictionary } from "@/lib/i18n/es";

// Países de residencia iniciales (corredores Europa / EE. UU. / Canadá). Ampliable.
const COUNTRIES: Array<[string, string, string]> = [
  ["ES", "España", "Spain"],
  ["US", "Estados Unidos", "United States"],
  ["CA", "Canadá", "Canada"],
  ["PT", "Portugal", "Portugal"],
  ["IT", "Italia", "Italy"],
  ["FR", "Francia", "France"],
  ["DE", "Alemania", "Germany"],
  ["NL", "Países Bajos", "Netherlands"],
  ["BE", "Bélgica", "Belgium"],
  ["IE", "Irlanda", "Ireland"],
];

export function RegisterForm({ t, locale }: { t: Dictionary["auth"]; locale: "es" | "en" }) {
  const [state, action, pending] = useActionState<FormState, FormData>(registerAction, {});
  const invalid = (f: string) => Boolean(state.fieldErrors?.[f]);
  const v = state.values ?? {};

  if (state.info) {
    return <Alert variant="success"><AlertDescription>{state.info}</AlertDescription></Alert>;
  }

  return (
    <Card>
      <CardContent>
        <form key={JSON.stringify(v)} action={action} className="grid gap-4 sm:grid-cols-2" noValidate>
          {state.error && (
            <Alert variant="destructive" className="sm:col-span-2"><AlertDescription>{state.error}</AlertDescription></Alert>
          )}
          <Field id="firstName" label={t.firstName} invalid={invalid("firstName")} defaultValue={v.firstName} autoComplete="given-name" />
          <Field id="lastName" label={t.lastName} invalid={invalid("lastName")} defaultValue={v.lastName} autoComplete="family-name" />
          <Field id="email" label={t.email} type="email" invalid={invalid("email")} defaultValue={v.email} autoComplete="email" className="sm:col-span-2" />
          <Field id="phone" label={t.phone} type="tel" placeholder="+34 600 000 000" invalid={invalid("phone")} defaultValue={v.phone} autoComplete="tel" />
          <div className="space-y-2">
            <Label htmlFor="country">{t.country}</Label>
            <NativeSelect id="country" name="country" defaultValue={v.country || "ES"} aria-invalid={invalid("country")}>
              {COUNTRIES.map(([code, es, en]) => (
                <option key={code} value={code}>{locale === "en" ? en : es}</option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="password">{t.password}</Label>
            <Input id="password" name="password" type="password" autoComplete="new-password" aria-invalid={invalid("password")} aria-describedby="password-hint" />
            <p id="password-hint" className="text-xs text-muted-foreground">{t.passwordHint}</p>
          </div>
          <label className="flex items-start gap-2.5 text-sm sm:col-span-2">
            <Checkbox name="acceptTerms" defaultChecked={v.acceptTerms === "on"} aria-invalid={invalid("acceptTerms")} className="mt-0.5" />
            <span>{t.acceptTerms} (<Link href="/legal#terminos" className="underline">ver</Link>)</span>
          </label>
          <label className="flex items-start gap-2.5 text-sm sm:col-span-2">
            <Checkbox name="acceptPrivacy" defaultChecked={v.acceptPrivacy === "on"} aria-invalid={invalid("acceptPrivacy")} className="mt-0.5" />
            <span>{t.acceptPrivacy} (<Link href="/legal#privacidad" className="underline">ver</Link>)</span>
          </label>
          <Button type="submit" className="w-full sm:col-span-2" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            {t.submitRegister}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function Field({
  id,
  label,
  invalid,
  className,
  ...props
}: { id: string; label: string; invalid: boolean; className?: string } & React.ComponentProps<"input">) {
  return (
    <div className={`space-y-2 ${className ?? ""}`}>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={id} aria-invalid={invalid} {...props} />
    </div>
  );
}
