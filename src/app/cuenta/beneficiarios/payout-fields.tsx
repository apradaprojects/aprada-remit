"use client";

import { useState } from "react";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError, TextField } from "@/components/form/field";

export type Bank = { code: string; name: string };

/** Campos de la cuenta de cobro en Venezuela (transferencia o Pago Móvil). */
export function PayoutFields({
  banks,
  values,
  errors,
}: {
  banks: Bank[];
  values: Record<string, string>;
  errors: Record<string, string>;
}) {
  const [method, setMethod] = useState(values.payoutMethod ?? "bank_transfer");
  const [bank, setBank] = useState(values.bankCode ?? "");
  return (
    <>
      <fieldset className="space-y-2 sm:col-span-2">
        <legend className="mb-2 text-sm font-medium">Método de cobro</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {[
            ["bank_transfer", "Transferencia bancaria", "Cuenta corriente o de ahorro (20 dígitos)"],
            ["pago_movil", "Pago Móvil", "Teléfono + banco + cédula"],
          ].map(([value, title, desc]) => (
            <label key={value} className="flex cursor-pointer items-start gap-3 rounded-lg border bg-white p-3 has-[:checked]:border-navy-900 has-[:checked]:ring-1 has-[:checked]:ring-navy-900">
              <input type="radio" name="payoutMethod" value={value} checked={method === value} onChange={() => setMethod(value)} className="mt-1" />
              <span>
                <span className="block text-sm font-medium">{title}</span>
                <span className="block text-xs text-muted-foreground">{desc}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="space-y-2">
        <Label htmlFor="bankCode">Banco</Label>
        <NativeSelect id="bankCode" name="bankCode" value={bank} onChange={(e) => setBank(e.target.value)} aria-invalid={Boolean(errors.bankCode)}>
          <option value="">Selecciona…</option>
          {banks.map((b) => <option key={b.code} value={b.code}>{b.code} · {b.name}</option>)}
        </NativeSelect>
        <FieldError id="bankCode" message={errors.bankCode} />
      </div>
      {method === "bank_transfer" ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="accountType">Tipo de cuenta</Label>
            <NativeSelect id="accountType" name="accountType" defaultValue={values.accountType ?? "corriente"}>
              <option value="corriente">Corriente</option>
              <option value="ahorro">Ahorro</option>
            </NativeSelect>
          </div>
          <TextField id="accountNumber" label="Número de cuenta (20 dígitos)" inputMode="numeric" autoComplete="off" defaultValue={values.accountNumber ?? ""}
            placeholder={bank ? `${bank}…` : "0102…"} error={errors.accountNumber} className="sm:col-span-2"
            hint="Debe empezar por el código del banco. Se guarda cifrado." />
        </>
      ) : (
        <TextField id="phone" label="Teléfono de Pago Móvil" type="tel" inputMode="tel" placeholder="0414 123 4567"
          defaultValue={values.phone ?? ""} error={errors.phone} />
      )}
    </>
  );
}
