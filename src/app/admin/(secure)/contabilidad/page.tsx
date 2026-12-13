import Link from "next/link";
import { CheckCircle2, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { formatMadrid } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { LEDGER_TYPE_LABELS } from "@/modules/treasury/labels";

export const metadata = { title: "Contabilidad" };

export default async function LedgerPage() {
  await requireStaff("ledger.read");
  const supabase = await createClient();
  const [{ data: check }, { data: balances }, { data: profit }, { data: journal }] = await Promise.all([
    supabase.rpc("admin_ledger_check"),
    supabase.from("ledger_account_balances").select("*").order("code"),
    supabase.from("order_profitability").select("*").order("recognized_at", { ascending: false }).limit(50),
    supabase
      .from("ledger_transactions")
      .select("id, reference, description, order_id, reversal_of_id, posted_at, ledger_entries(account_code, side, amount, currency)")
      .order("posted_at", { ascending: false })
      .limit(30),
  ]);
  const rows = (check ?? []) as Array<{ currency: CurrencyCode; treasury_balance: string; ledger_balance: string; difference: string }>;
  const balanced = rows.length > 0 && rows.every((r) => Number(r.difference) === 0);
  const pnl = (["EUR", "USD", "CAD"] as const).map((c) => {
    const of = (type: string) => (balances ?? []).filter((b) => b.currency === c && b.type === type).reduce((a, b) => a + Number(b.balance), 0);
    return { c, income: of("income"), expense: of("expense") };
  });

  return (
    <>
      <PageHeader title="Contabilidad" description="Libro mayor de partida doble generado automáticamente por cada operación y movimiento. Inmutable." />

      <Alert variant={balanced ? "success" : "destructive"} className="mb-6" data-testid="ledger-check">
        {balanced ? <CheckCircle2 /> : <TriangleAlert />}
        <AlertTitle>{balanced ? "Tesorería y contabilidad cuadran" : "Descuadre entre tesorería y contabilidad"}</AlertTitle>
        <AlertDescription>
          {rows.map((r) => (
            <span key={r.currency} className="mr-4 tabular">
              {r.currency}: bancos {formatMoney(r.treasury_balance, r.currency)} · contable {formatMoney(r.ledger_balance, r.currency)}
              {Number(r.difference) !== 0 && <strong> · diferencia {formatMoney(r.difference, r.currency)}</strong>}
            </span>
          ))}
        </AlertDescription>
      </Alert>

      <div className="mb-6 grid gap-4 md:grid-cols-2">
        {pnl.map((p) => (
          <Card key={p.c}>
            <CardHeader className="pb-2"><CardDescription>Resultado {p.c} (ingresos − gastos)</CardDescription><CardTitle className="text-2xl tabular" data-testid={`pnl-${p.c}`}>{formatMoney(p.income - p.expense, p.c)}</CardTitle></CardHeader>
            <CardContent className="text-xs text-muted-foreground tabular">Ingresos {formatMoney(p.income, p.c)} · Gastos {formatMoney(p.expense, p.c)}</CardContent>
          </Card>
        ))}
      </div>

      <Card className="mb-6 py-0">
        <CardHeader className="pt-6"><CardTitle className="text-base">Balance de sumas y saldos</CardTitle></CardHeader>
        <Table>
          <TableHeader>
            <TableRow><TableHead className="pl-6">Cuenta</TableHead><TableHead>Tipo</TableHead><TableHead className="text-right">Debe</TableHead><TableHead className="text-right">Haber</TableHead><TableHead className="pr-6 text-right">Saldo</TableHead></TableRow>
          </TableHeader>
          <TableBody data-testid="trial-balance">
            {(balances ?? []).filter((b) => Number(b.total_debit) > 0 || Number(b.total_credit) > 0).map((b) => (
              <TableRow key={b.code}>
                <TableCell className="pl-6"><span className="font-mono text-xs">{b.code}</span> {b.name}</TableCell>
                <TableCell className="text-sm">{LEDGER_TYPE_LABELS[b.type] ?? b.type}</TableCell>
                <TableCell className="text-right tabular">{formatMoney(b.total_debit, b.currency as CurrencyCode)}</TableCell>
                <TableCell className="text-right tabular">{formatMoney(b.total_credit, b.currency as CurrencyCode)}</TableCell>
                <TableCell className="pr-6 text-right font-medium tabular">{formatMoney(b.balance, b.currency as CurrencyCode)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Card className="mb-6 py-0">
        <CardHeader className="pt-6"><CardTitle className="text-base">Rentabilidad por operación</CardTitle><CardDescription>Comisión + margen cambiario − gastos bancarios imputados. Se reconoce al pagar en Venezuela.</CardDescription></CardHeader>
        <Table>
          <TableHeader>
            <TableRow><TableHead className="pl-6">Operación</TableHead><TableHead className="text-right">Envío</TableHead><TableHead className="text-right">Comisión</TableHead><TableHead className="text-right">Margen FX</TableHead><TableHead className="text-right">Gastos</TableHead><TableHead className="pr-6 text-right">Beneficio</TableHead></TableRow>
          </TableHeader>
          <TableBody data-testid="profitability">
            {(profit ?? []).length === 0 && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">Aún no hay operaciones pagadas.</TableCell></TableRow>}
            {(profit ?? []).map((p) => {
              const c = p.source_currency as CurrencyCode;
              return (
                <TableRow key={p.order_id}>
                  <TableCell className="pl-6"><Link href={`/admin/operaciones/${p.order_id}`} className="font-mono text-xs hover:underline">{p.reference}</Link><p className="text-xs text-muted-foreground">{formatMadrid(p.recognized_at)}</p></TableCell>
                  <TableCell className="text-right tabular">{formatMoney(p.send_amount, c)}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(p.fee_amount, c)}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(p.fx_margin_amount, c)}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(p.bank_costs, c)}</TableCell>
                  <TableCell className="pr-6 text-right font-semibold tabular">{formatMoney(p.net_profit, c)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Diario (últimos asientos)</CardTitle></CardHeader>
        <CardContent className="space-y-3" data-testid="journal">
          {(journal ?? []).map((t) => (
            <div key={t.id} className="rounded-lg border p-3 text-sm">
              <div className="mb-2 flex flex-wrap justify-between gap-2">
                <span className="font-medium">{t.description}</span>
                <span className="text-xs text-muted-foreground"><span className="font-mono">{t.reference}</span> · {formatMadrid(t.posted_at)}</span>
              </div>
              <table className="w-full text-xs tabular">
                <tbody>
                  {(t.ledger_entries as Array<{ account_code: string; side: string; amount: string; currency: CurrencyCode }>).map((e, i) => (
                    <tr key={i}>
                      <td className={`py-0.5 font-mono ${e.side === "credit" ? "pl-8" : ""}`}>{e.account_code}</td>
                      <td className="text-right">{e.side === "debit" ? formatMoney(e.amount, e.currency) : ""}</td>
                      <td className="text-right">{e.side === "credit" ? formatMoney(e.amount, e.currency) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
