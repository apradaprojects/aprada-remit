"use client";

import { useActionState, useState } from "react";
import { Loader2, Plus, Undo2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldError, TextField } from "@/components/form/field";
import type { ActionState } from "@/components/form/action-state";
import {
  createAccountAction, createCardAccountAction, createWalletAction, liquidityPurchaseAction, reconciliationAction, recordMovementAction,
  reverseMovementAction, toggleAccountAction, transferAction,
} from "./actions";

export type AccountOption = { id: string; name: string; currency: string; purpose: string; isActive: boolean; network?: string | null };

function Feedback({ state }: { state: ActionState }) {
  if (state.error) return <Alert variant="destructive"><AlertDescription>{state.error}</AlertDescription></Alert>;
  if (state.ok) return <Alert variant="success"><AlertDescription>{state.ok}</AlertDescription></Alert>;
  return null;
}

function AccountSelect({ id, name, label, accounts, value, error, filter }: {
  id: string; name: string; label: string; accounts: AccountOption[]; value?: string; error?: string; filter?: (a: AccountOption) => boolean;
}) {
  const list = accounts.filter((a) => a.isActive && (!filter || filter(a)));
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} name={name} defaultValue={value ?? ""} aria-invalid={Boolean(error)}>
        <option value="">Elige…</option>
        {list.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.currency}{a.network ? ` (${a.network})` : ""}</option>)}
      </NativeSelect>
      <FieldError id={id} message={error} />
    </div>
  );
}

function Submit({ pending, label }: { pending: boolean; label: string }) {
  return <Button type="submit" variant="secondary" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Plus />}{label}</Button>;
}

export function MovementForm({ accounts, canAdjust, canOverride }: { accounts: AccountOption[]; canAdjust: boolean; canOverride: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(recordMovementAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  return (
    <form key={state.ok ?? JSON.stringify(v)} action={action} className="grid gap-3 sm:grid-cols-2" noValidate data-testid="movement-form">
      <div className="sm:col-span-2"><Feedback state={state} /></div>
      <AccountSelect id="mv-account" name="accountId" label="Cuenta" accounts={accounts} value={v.accountId} error={e.accountId} />
      <div className="space-y-2">
        <Label htmlFor="mv-kind">Tipo</Label>
        <NativeSelect id="mv-kind" name="kind" defaultValue={v.kind ?? "bank_fee"}>
          <option value="bank_fee">Gasto bancario (salida)</option>
          {canAdjust && <option value="adjustment_in">Ajuste: entrada</option>}
          {canAdjust && <option value="adjustment_out">Ajuste: salida</option>}
        </NativeSelect>
      </div>
      <TextField id="mv-amount" name="amount" label="Importe" inputMode="decimal" defaultValue={v.amount ?? ""} error={e.amount} />
      <TextField id="mv-date" name="occurredAt" label="Fecha (Madrid, opcional)" type="datetime-local" defaultValue={v.occurredAt ?? ""} error={e.occurredAt} />
      <TextField id="mv-desc" name="description" label="Concepto" defaultValue={v.description ?? ""} error={e.description} className="sm:col-span-2" />
      <TextField id="mv-ref" name="externalReference" label="Referencia bancaria (opcional)" defaultValue={v.externalReference ?? ""} />
      <TextField id="mv-order" name="orderRef" label="Imputar a operación (YU-…, opcional)" defaultValue={v.orderRef ?? ""} error={e.orderRef} />
      {canOverride && (
        <TextField id="mv-override" name="overrideNote" label="Autorización de saldo negativo (motivo, solo si es imprescindible)" defaultValue={v.overrideNote ?? ""} className="sm:col-span-2" />
      )}
      <div className="sm:col-span-2"><Submit pending={pending} label="Registrar movimiento" /></div>
    </form>
  );
}

export function PurchaseForm({ accounts }: { accounts: AccountOption[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(liquidityPurchaseAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  const [out, setOut] = useState(v.amountOut ?? "");
  const [inn, setIn] = useState(v.amountIn ?? "");
  const [toId, setToId] = useState(v.toAccount ?? "");
  const toCur = accounts.find((a) => a.id === toId)?.currency ?? "VES";
  const rate = Number(inn.replace(",", ".")) / Number(out.replace(",", "."));
  return (
    <form key={state.ok ?? JSON.stringify(v)} action={action} className="grid gap-3 sm:grid-cols-2" noValidate data-testid="purchase-form">
      <div className="sm:col-span-2"><Feedback state={state} /></div>
      <AccountSelect id="lp-from" name="fromAccount" label="Paga desde (EUR/USD/CAD)" accounts={accounts} value={v.fromAccount} error={e.fromAccount} filter={(a) => a.currency === "EUR" || a.currency === "USD" || a.currency === "CAD"} />
      <TextField id="lp-out" name="amountOut" label="Importe entregado" inputMode="decimal" value={out} onChange={(ev) => setOut(ev.target.value)} error={e.amountOut} />
      <div className="space-y-2">
        <Label htmlFor="lp-to">Recibe en (VES o wallet USDT)</Label>
        <NativeSelect id="lp-to" name="toAccount" value={toId} onChange={(ev) => setToId(ev.target.value)} aria-invalid={Boolean(e.toAccount)}>
          <option value="">Elige…</option>
          {accounts.filter((a) => a.isActive && (a.currency === "VES" || a.currency === "USDT")).map((a) => (
            <option key={a.id} value={a.id}>{a.name} · {a.currency}{a.network ? ` (${a.network})` : ""}</option>
          ))}
        </NativeSelect>
        <FieldError id="lp-to" message={e.toAccount} />
      </div>
      <TextField id="lp-in" name="amountIn" label={`${toCur} recibidos`} inputMode="decimal" value={inn} onChange={(ev) => setIn(ev.target.value)} error={e.amountIn} />
      <p className="text-xs text-muted-foreground sm:col-span-2" data-testid="purchase-rate">
        Tasa implícita: {Number.isFinite(rate) && rate > 0 ? rate.toLocaleString("es-ES", { maximumFractionDigits: 4 }) : "—"} {toCur} por unidad
      </p>
      <TextField id="lp-desc" name="description" label="Concepto (opcional)" defaultValue={v.description ?? ""} />
      <TextField id="lp-ref" name="externalReference" label="Referencia (opcional)" defaultValue={v.externalReference ?? ""} />
      <TextField id="lp-date" name="occurredAt" label="Fecha (Madrid, opcional)" type="datetime-local" defaultValue={v.occurredAt ?? ""} error={e.occurredAt} />
      <div className="sm:col-span-2"><Submit pending={pending} label="Registrar compra de liquidez" /></div>
    </form>
  );
}

export function TransferForm({ accounts }: { accounts: AccountOption[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(transferAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  return (
    <form key={state.ok ?? JSON.stringify(v)} action={action} className="grid gap-3 sm:grid-cols-2" noValidate>
      <div className="sm:col-span-2"><Feedback state={state} /></div>
      <AccountSelect id="tr-from" name="fromAccount" label="Desde" accounts={accounts} value={v.fromAccount} error={e.fromAccount} />
      <AccountSelect id="tr-to" name="toAccount" label="Hacia" accounts={accounts} value={v.toAccount} error={e.toAccount} />
      <TextField id="tr-amount" name="amount" label="Importe" inputMode="decimal" defaultValue={v.amount ?? ""} error={e.amount} />
      <TextField id="tr-desc" name="description" label="Concepto (opcional)" defaultValue={v.description ?? ""} />
      <div className="sm:col-span-2"><Submit pending={pending} label="Registrar traspaso" /></div>
    </form>
  );
}

export function AccountForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(createAccountAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  return (
    <form key={state.ok ?? JSON.stringify(v)} action={action} className="grid gap-3 sm:grid-cols-2" noValidate data-testid="account-form">
      <div className="sm:col-span-2"><Feedback state={state} /></div>
      <TextField id="ac-name" name="name" label="Nombre interno" defaultValue={v.name ?? ""} error={e.name} />
      <TextField id="ac-bank" name="bankName" label="Banco" defaultValue={v.bankName ?? ""} error={e.bankName} />
      <div className="space-y-2">
        <Label htmlFor="ac-currency">Moneda</Label>
        <NativeSelect id="ac-currency" name="currency" defaultValue={v.currency ?? "EUR"}><option>EUR</option><option>USD</option><option>VES</option></NativeSelect>
      </div>
      <div className="space-y-2">
        <Label htmlFor="ac-purpose">Uso</Label>
        <NativeSelect id="ac-purpose" name="purpose" defaultValue={v.purpose ?? "operating"}>
          <option value="collection">Cobro a clientes</option>
          <option value="payout">Pagos a beneficiarios</option>
          <option value="liquidity">Liquidez</option>
          <option value="operating">Operativa</option>
        </NativeSelect>
      </div>
      <TextField id="ac-country" name="country" label="País (ES, US, VE…)" defaultValue={v.country ?? "ES"} error={e.country} />
      <TextField id="ac-opening" name="openingBalance" label="Saldo inicial" inputMode="decimal" defaultValue={v.openingBalance ?? "0"} error={e.openingBalance} />
      <TextField id="ac-holder" name="holderName" label="Titular (opcional)" defaultValue={v.holderName ?? ""} />
      <TextField id="ac-masked" name="accountMasked" label="Número enmascarado (opcional)" placeholder="ES12 •••• 3456" defaultValue={v.accountMasked ?? ""} />
      <p className="text-xs text-muted-foreground sm:col-span-2">El saldo inicial genera su asiento de apertura y no se puede modificar después (se corrige con ajustes).</p>
      <div className="sm:col-span-2"><Submit pending={pending} label="Crear cuenta" /></div>
    </form>
  );
}

export function WalletForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(createWalletAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  return (
    <form key={state.ok ?? JSON.stringify(v)} action={action} className="grid gap-3 sm:grid-cols-2" noValidate data-testid="wallet-form">
      <div className="sm:col-span-2"><Feedback state={state} /></div>
      <TextField id="wl-name" name="name" label="Nombre interno" defaultValue={v.name ?? ""} error={e.name} placeholder="Wallet pagos USDT TRON" />
      <div className="space-y-2">
        <Label htmlFor="wl-network">Red</Label>
        <NativeSelect id="wl-network" name="network" defaultValue={v.network ?? "TRON"}>
          <option value="TRON">TRON (TRC-20)</option>
          <option value="ETHEREUM">Ethereum (ERC-20)</option>
        </NativeSelect>
      </div>
      <TextField id="wl-masked" name="addressMasked" label="Dirección abreviada" placeholder="TXyz…9AbC" defaultValue={v.addressMasked ?? ""} error={e.addressMasked} />
      <TextField id="wl-opening" name="openingBalance" label="Saldo inicial (USDT)" inputMode="decimal" defaultValue={v.openingBalance ?? "0"} error={e.openingBalance} />
      <p className="text-xs text-muted-foreground sm:col-span-2">
        Solo se guarda una versión abreviada para identificarla. Las claves privadas o frases semilla nunca se introducen en la plataforma: los envíos USDT se hacen desde tu wallet o exchange y aquí se registra el hash.
      </p>
      <div className="sm:col-span-2"><Submit pending={pending} label="Crear wallet" /></div>
    </form>
  );
}

export function CardAccountForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(createCardAccountAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  return (
    <form key={state.ok ?? JSON.stringify(v)} action={action} className="grid gap-3 sm:grid-cols-2" noValidate data-testid="card-account-form">
      <div className="sm:col-span-2"><Feedback state={state} /></div>
      <TextField id="ca-name" name="name" label="Nombre interno" defaultValue={v.name ?? ""} error={e.name} placeholder="Stripe EUR" />
      <div className="space-y-2">
        <Label htmlFor="ca-currency">Moneda</Label>
        <NativeSelect id="ca-currency" name="currency" defaultValue={v.currency ?? "EUR"}><option>EUR</option><option>USD</option></NativeSelect>
      </div>
      <TextField id="ca-opening" name="openingBalance" label="Saldo inicial" inputMode="decimal" defaultValue={v.openingBalance ?? "0"} error={e.openingBalance} />
      <p className="text-xs text-muted-foreground sm:col-span-2">
        Refleja el saldo de Stripe. Los cobros con tarjeta entran aquí al confirmarse y la comisión de Stripe se registra como gasto. Las liquidaciones de Stripe al banco se anotan con un traspaso.
      </p>
      <div className="sm:col-span-2"><Submit pending={pending} label="Crear cuenta de tarjetas" /></div>
    </form>
  );
}

export function ReconciliationForm({ accounts, today }: { accounts: AccountOption[]; today: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reconciliationAction, {});
  const v = state.ok ? {} : (state.values ?? {});
  const e = state.fieldErrors ?? {};
  return (
    <form key={state.ok ?? JSON.stringify(v)} action={action} className="grid gap-3 sm:grid-cols-2" noValidate data-testid="reconciliation-form">
      <div className="sm:col-span-2"><Feedback state={state} /></div>
      <AccountSelect id="rc-account" name="accountId" label="Cuenta" accounts={accounts} value={v.accountId} error={e.accountId} />
      <TextField id="rc-date" name="statementDate" label="Fecha del extracto" type="date" max={today} defaultValue={v.statementDate ?? today} error={e.statementDate} />
      <TextField id="rc-balance" name="statementBalance" label="Saldo según el banco" inputMode="decimal" defaultValue={v.statementBalance ?? ""} error={e.statementBalance} />
      <TextField id="rc-note" name="note" label="Nota (opcional)" defaultValue={v.note ?? ""} />
      <div className="sm:col-span-2"><Submit pending={pending} label="Conciliar" /></div>
    </form>
  );
}

export function ToggleAccount({ id, active }: { id: string; active: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(toggleAccountAction, {});
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="accountId" value={id} />
      <input type="hidden" name="active" value={String(!active)} />
      <Button key={active ? "off" : "on"} type="submit" size="sm" variant="ghost" disabled={pending}>{active ? "Desactivar" : "Activar"}</Button>
      {state.error && <span className="text-xs text-destructive">{state.error}</span>}
    </form>
  );
}

export function ReverseMovement({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reverseMovementAction, {});
  const [open, setOpen] = useState(false);
  if (state.ok) return <span className="text-xs text-success">Retrocedido</span>;
  if (!open) return <Button key="open" type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}><Undo2 />Retroceder</Button>;
  return (
    <form action={action} className="flex items-center gap-1">
      <input type="hidden" name="movementId" value={id} />
      <Input name="reason" placeholder="Motivo" className="h-8 w-40" aria-label="Motivo de la retrocesión" />
      <Button key="go" type="submit" size="sm" variant="destructive" disabled={pending}>OK</Button>
      {state.error && <span className="text-xs text-destructive">{state.error}</span>}
    </form>
  );
}
