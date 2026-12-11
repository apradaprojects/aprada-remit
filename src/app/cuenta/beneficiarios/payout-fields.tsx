"use client";

import { useState } from "react";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldError, TextField } from "@/components/form/field";
import { CRYPTO_NETWORKS, NETWORK_LABELS } from "@/modules/beneficiaries/wallet";

export type Bank = { code: string; name: string };

/** Campos de la cuenta de cobro: transferencia o Pago Móvil en Venezuela, o wallet USDT. */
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
        <div className="grid gap-2 sm:grid-cols-3">
          {[
            ["bank_transfer", "Transferencia bancaria", "Bolívares · cuenta corriente o de ahorro (20 dígitos)"],
            ["pago_movil", "Pago Móvil", "Bolívares · teléfono + banco + cédula"],
            ["crypto_wallet", "Wallet USDT", "USDT en red TRON (TRC-20) o Ethereum (ERC-20)"],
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
      {method === "crypto_wallet" ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="cryptoNetwork">Red</Label>
            <NativeSelect id="cryptoNetwork" name="cryptoNetwork" defaultValue={values.cryptoNetwork ?? "TRON"} aria-invalid={Boolean(errors.cryptoNetwork)}>
              {CRYPTO_NETWORKS.map((n) => <option key={n} value={n}>{NETWORK_LABELS[n]}</option>)}
            </NativeSelect>
            <FieldError id="cryptoNetwork" message={errors.cryptoNetwork} />
          </div>
          <TextField id="walletAddress" label="Dirección de la wallet" autoComplete="off" spellCheck={false}
            defaultValue={values.walletAddress ?? ""} placeholder="T… o 0x…" error={errors.walletAddress} className="sm:col-span-2"
            hint="Cópiala y pégala desde la wallet del beneficiario. Se comprueba el formato de la red y se guarda cifrada." />
          <div className="space-y-1 sm:col-span-2">
            <label className="flex items-start gap-2.5 text-sm">
              <Checkbox name="networkConfirmed" aria-invalid={Boolean(errors.networkConfirmed)} className="mt-0.5" />
              <span>La dirección es de la red indicada. Si la red no coincide, los USDT se pierden y no se pueden recuperar.</span>
            </label>
            <FieldError id="networkConfirmed" message={errors.networkConfirmed} />
          </div>
        </>
      ) : (
        <>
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
      )}
    </>
  );
}
