import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { formatMadrid, serverNowMs } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { MOVEMENT_LABELS, PURPOSE_LABELS } from "@/modules/treasury/labels";
import {
  AccountForm, CardAccountForm, MovementForm, PurchaseForm, ReconciliationForm, ReverseMovement, ToggleAccount, TransferForm, WalletForm, type AccountOption,
} from "./forms";

export const metadata = { title: "Tesorería" };

export default async function TreasuryPage({ searchParams }: { searchParams: Promise<{ cuenta?: string }> }) {
  const access = await requireStaff("treasury.read");
  const { cuenta = "" } = await searchParams;
  const supabase = await createClient();
  let movQuery = supabase
    .from("treasury_movements")
    .select("id, bank_account_id, direction, kind, amount, currency, order_id, reversal_of_id, description, external_reference, occurred_at, negative_override_note, remittance_orders(reference)")
    .order("occurred_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(100);
  if (/^[0-9a-f-]{36}$/.test(cuenta)) movQuery = movQuery.eq("bank_account_id", cuenta);

  const [{ data: balances }, { data: accounts }, { data: movements }, { data: reservations }, { data: recons }, { data: reversed }] = await Promise.all([
    supabase.from("bank_account_balances").select("*"),
    supabase.from("bank_accounts").select("id, name, bank_name, currency, purpose, account_masked, is_active, show_in_payment_instructions, crypto_network, collection_channel").order("currency").order("name"),
    movQuery,
    supabase.from("liquidity_reservations").select("id, amount, created_at, bank_account_id, order_id, remittance_orders(reference, status)").eq("status", "active").order("created_at"),
    supabase.from("bank_reconciliations").select("id, bank_account_id, statement_date, statement_balance, computed_balance, difference, status, note, created_at").order("created_at", { ascending: false }).limit(20),
    supabase.from("treasury_movements").select("reversal_of_id").not("reversal_of_id", "is", null),
  ]);
  const bal = new Map((balances ?? []).map((b) => [b.bank_account_id, b]));
  const name = new Map((accounts ?? []).map((a) => [a.id, a.name]));
  const reversedIds = new Set((reversed ?? []).map((r) => r.reversal_of_id));
  const manage = can(access, "treasury.manage");
  const adjust = can(access, "ledger.adjust");
  const options: AccountOption[] = (accounts ?? []).map((a) => ({ id: a.id, name: a.name, currency: a.currency, purpose: a.purpose, isActive: a.is_active, network: a.crypto_network }));
  const totals = (["EUR", "USD", "CAD", "VES", "USDT"] as const).map((c) => {
    const rows = (balances ?? []).filter((b) => b.currency === c && b.is_active);
    const sum = (k: "current_balance" | "reserved" | "available") => rows.reduce((a, r) => a + Number(r[k]), 0);
    return { c, current: sum("current_balance"), reserved: sum("reserved"), available: sum("available") };
  });
  const today = new Date(serverNowMs()).toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" });

  return (
    <>
      <PageHeader title="Tesorería" description="Saldos calculados a partir de movimientos inmutables. Entorno DEMO: son registros, no órdenes bancarias." />
      <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4" data-testid="treasury-totals">
        {totals.map((t) => (
          <Card key={t.c}>
            <CardHeader className="pb-2"><CardDescription>Disponible {t.c}</CardDescription><CardTitle className="text-2xl tabular" data-testid={`available-${t.c}`}>{formatMoney(t.available, t.c)}</CardTitle></CardHeader>
            <CardContent className="space-y-0.5 text-xs text-muted-foreground tabular">
              <p>Saldo: {formatMoney(t.current, t.c)}</p>
              <p>Reservado para pagos: {formatMoney(t.reserved, t.c)}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mb-6 py-0">
        <CardHeader className="pt-6"><CardTitle className="text-base">Cuentas</CardTitle></CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Cuenta</TableHead><TableHead>Uso</TableHead><TableHead className="text-right">Saldo</TableHead>
              <TableHead className="text-right">Reservado</TableHead><TableHead className="text-right">Disponible</TableHead><TableHead className="pr-6">Estado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(accounts ?? []).map((a) => {
              const b = bal.get(a.id);
              const cur = a.currency as CurrencyCode;
              return (
                <TableRow key={a.id} data-account={a.name}>
                  <TableCell className="pl-6">
                    <Link href={`/admin/tesoreria?cuenta=${a.id}`} className="font-medium hover:underline">{a.name}</Link>
                    <p className="text-xs text-muted-foreground">{a.crypto_network ? `USDT · red ${a.crypto_network}` : a.bank_name}{a.account_masked ? ` · ${a.account_masked}` : ""}</p>
                  </TableCell>
                  <TableCell className="text-sm">{PURPOSE_LABELS[a.purpose] ?? a.purpose}{a.collection_channel === "card" && <Badge variant="secondary" className="ml-2">Tarjeta</Badge>}{a.show_in_payment_instructions && <Badge variant="secondary" className="ml-2">Instrucciones</Badge>}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(b?.current_balance ?? 0, cur)}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(b?.reserved ?? 0, cur)}</TableCell>
                  <TableCell className="text-right font-medium tabular">{formatMoney(b?.available ?? 0, cur)}</TableCell>
                  <TableCell className="pr-6">
                    <div className="flex items-center gap-2">
                      <Badge variant={a.is_active ? "success" : "muted"}>{a.is_active ? "Activa" : "Inactiva"}</Badge>
                      {manage && <ToggleAccount id={a.id} active={a.is_active} />}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>

      {(reservations ?? []).length > 0 && (
        <Card className="mb-6">
          <CardHeader><CardTitle className="text-base">Liquidez reservada para pagos aprobados</CardTitle><CardDescription>Se consumen al registrar el pago y se liberan si la operación se reembolsa o vuelve atrás.</CardDescription></CardHeader>
          <CardContent>
            <ul className="divide-y rounded-lg border text-sm" data-testid="reservations">
              {reservations!.map((r) => {
                const o = r.remittance_orders as unknown as { reference: string } | null;
                return (
                  <li key={r.id} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                    <Link href={`/admin/operaciones/${r.order_id}`} className="font-mono text-xs hover:underline">{o?.reference}</Link>
                    <span className="text-muted-foreground">{name.get(r.bank_account_id)}</span>
                    <span className="tabular font-medium">{formatMoney(r.amount, ((accounts ?? []).find((a) => a.id === r.bank_account_id)?.currency ?? "VES") as CurrencyCode)}</span>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card className="mb-6 py-0">
        <CardHeader className="pt-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><CardTitle className="text-base">Movimientos</CardTitle><CardDescription>Inmutables: los errores se corrigen con una retrocesión.</CardDescription></div>
            <form className="flex gap-2">
              <NativeSelect name="cuenta" defaultValue={cuenta} className="w-56">
                <option value="">Todas las cuentas</option>
                {(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </NativeSelect>
              <Button type="submit" variant="outline">Filtrar</Button>
            </form>
          </div>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Fecha</TableHead><TableHead>Cuenta</TableHead><TableHead>Tipo</TableHead><TableHead>Concepto</TableHead>
              <TableHead className="text-right">Importe</TableHead><TableHead className="pr-6" />
            </TableRow>
          </TableHeader>
          <TableBody data-testid="movements">
            {(movements ?? []).length === 0 && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">Sin movimientos.</TableCell></TableRow>}
            {(movements ?? []).map((m) => {
              const o = m.remittance_orders as unknown as { reference: string } | null;
              const signed = (m.direction === "in" ? "+" : "−") + formatMoney(m.amount, m.currency as CurrencyCode);
              return (
                <TableRow key={m.id}>
                  <TableCell className="pl-6 text-xs tabular">{formatMadrid(m.occurred_at)}</TableCell>
                  <TableCell className="text-sm">{name.get(m.bank_account_id)}</TableCell>
                  <TableCell className="text-sm">{MOVEMENT_LABELS[m.kind] ?? m.kind}</TableCell>
                  <TableCell className="max-w-72 text-sm">
                    <p className="truncate">{m.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {o && <Link href={`/admin/operaciones/${m.order_id}`} className="font-mono hover:underline">{o.reference}</Link>}
                      {m.external_reference && ` · ref. ${m.external_reference}`}
                      {m.negative_override_note && ` · autorización: ${m.negative_override_note}`}
                    </p>
                  </TableCell>
                  <TableCell className={`text-right font-medium tabular ${m.direction === "in" ? "text-success" : ""}`}>{signed}</TableCell>
                  <TableCell className="pr-6 text-right">
                    {adjust && manage && ["bank_fee", "adjustment"].includes(m.kind) && !reversedIds.has(m.id) && <ReverseMovement id={m.id} />}
                    {reversedIds.has(m.id) && <Badge variant="muted">Retrocedido</Badge>}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>

      {manage && (
        <div className="mb-6 grid gap-4 xl:grid-cols-2">
          <Card><CardHeader><CardTitle className="text-base">Compra de liquidez VES / USDT</CardTitle><CardDescription>Conversión EUR/USD → VES o USDT realizada fuera de la plataforma.</CardDescription></CardHeader><CardContent><PurchaseForm accounts={options} /></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Gasto bancario o ajuste</CardTitle><CardDescription>Los ajustes requieren permiso contable.</CardDescription></CardHeader><CardContent><MovementForm accounts={options} canAdjust={adjust} canOverride={can(access, "treasury.override_negative")} /></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Conciliar con extracto</CardTitle><CardDescription>Compara el saldo del banco con el calculado al cierre del día.</CardDescription></CardHeader><CardContent><ReconciliationForm accounts={options} today={today} /></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Traspaso entre cuentas</CardTitle><CardDescription>Misma moneda.</CardDescription></CardHeader><CardContent><TransferForm accounts={options} /></CardContent></Card>
          <Card className="xl:col-span-2"><CardHeader><CardTitle className="text-base">Nueva cuenta bancaria</CardTitle></CardHeader><CardContent><AccountForm /></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Nueva wallet USDT (pagos)</CardTitle><CardDescription>Desde la que se envían los USDT a los beneficiarios.</CardDescription></CardHeader><CardContent><WalletForm /></CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Cuenta de cobros con tarjeta (Stripe)</CardTitle><CardDescription>Necesaria para ofrecer pago con tarjeta en esa moneda.</CardDescription></CardHeader><CardContent><CardAccountForm /></CardContent></Card>
        </div>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Conciliaciones</CardTitle></CardHeader>
        <CardContent>
          {(recons ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Aún no hay conciliaciones.</p> : (
            <ul className="divide-y rounded-lg border text-sm" data-testid="reconciliations">
              {recons!.map((r) => {
                const a = (accounts ?? []).find((x) => x.id === r.bank_account_id);
                const cur = (a?.currency ?? "EUR") as CurrencyCode;
                return (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                    <span>{a?.name} · extracto {r.statement_date}</span>
                    <span className="text-xs text-muted-foreground tabular">banco {formatMoney(r.statement_balance, cur)} · calculado {formatMoney(r.computed_balance, cur)}</span>
                    <Badge variant={r.status === "matched" ? "success" : "destructive"}>{r.status === "matched" ? "Cuadra" : `Diferencia ${formatMoney(r.difference, cur)}`}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
