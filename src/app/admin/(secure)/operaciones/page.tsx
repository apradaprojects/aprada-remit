import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/money";
import { formatMadrid } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { describeSnapshot, type BeneficiarySnapshot } from "@/modules/orders/display";
import { ORDER_STATUS_LABELS, ORDER_STATUSES, statusBadge, type OrderStatus } from "@/modules/orders/status";

export const metadata = { title: "Operaciones" };

/** Colas de trabajo del equipo: qué necesita acción humana ahora */
const QUEUES: { key: string; label: string; statuses: OrderStatus[] }[] = [
  { key: "revisar-pago", label: "Pagos por comprobar", statuses: ["proof_uploaded", "payment_under_review"] },
  { key: "pagar", label: "Por aprobar / pagar en Venezuela", statuses: ["funds_confirmed", "pending_payout"] },
  { key: "confirmar", label: "Pendientes de confirmar entrega", statuses: ["payout_sent", "beneficiary_paid"] },
  { key: "incidencias", label: "En revisión / reembolso", statuses: ["under_review", "payment_not_found", "refund_pending"] },
  { key: "esperando", label: "Esperando pago del cliente", statuses: ["pending_payment"] },
];

export default async function AdminOrdersPage({ searchParams }: { searchParams: Promise<{ q?: string; estado?: string; cola?: string }> }) {
  await requireStaff("orders.read");
  const { q = "", estado = "", cola = "" } = await searchParams;
  const supabase = await createClient();
  let query = supabase
    .from("remittance_orders")
    .select("id, reference, status, source_currency, send_amount, receive_amount, payout_currency, payment_method, beneficiary_snapshot, created_at, updated_at, payment_due_at")
    .order("updated_at", { ascending: false })
    .limit(200);
  const term = q.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
  if (term) query = query.ilike("reference", `%${term}%`);
  const queue = QUEUES.find((x) => x.key === cola);
  if ((ORDER_STATUSES as readonly string[]).includes(estado)) query = query.eq("status", estado);
  else if (queue) query = query.in("status", queue.statuses);

  const [{ data: orders }, { data: open }] = await Promise.all([
    query,
    supabase.from("remittance_orders").select("status").in("status", QUEUES.flatMap((x) => x.statuses)).limit(5000),
  ]);
  const counts = new Map<string, number>();
  for (const r of open ?? []) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);

  return (
    <>
      <PageHeader title="Operaciones" description="Gestión manual del ciclo de cada remesa. Entorno DEMO: sin movimiento de dinero real." />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="order-queues">
        {QUEUES.map((x) => {
          const n = x.statuses.reduce((a, s) => a + (counts.get(s) ?? 0), 0);
          return (
            <Link
              key={x.key}
              href={cola === x.key ? "/admin/operaciones" : `/admin/operaciones?cola=${x.key}`}
              className={`rounded-xl border bg-white p-4 hover:border-navy-300 ${cola === x.key ? "border-navy-800 ring-1 ring-navy-800" : ""}`}
            >
              <p className="text-xs text-muted-foreground">{x.label}</p>
              <p className="mt-1 text-2xl font-semibold tabular">{n}</p>
            </Link>
          );
        })}
      </div>
      <form className="mb-4 flex flex-wrap gap-2">
        <Input name="q" defaultValue={q} placeholder="Referencia (YU-…)" className="w-56" />
        <NativeSelect name="estado" defaultValue={estado} className="w-64">
          <option value="">Todos los estados</option>
          {ORDER_STATUSES.map((s) => <option key={s} value={s}>{ORDER_STATUS_LABELS[s].es}</option>)}
        </NativeSelect>
        <Button type="submit" variant="outline">Filtrar</Button>
      </form>
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Referencia</TableHead><TableHead>Beneficiario</TableHead><TableHead className="text-right">Envía</TableHead>
              <TableHead className="text-right">Recibe</TableHead><TableHead>Estado</TableHead><TableHead className="pr-6">Actualizada</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(orders ?? []).length === 0 && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">Sin operaciones.</TableCell></TableRow>}
            {(orders ?? []).map((o) => {
              const b = statusBadge(o.status);
              const ben = describeSnapshot(o.beneficiary_snapshot as BeneficiarySnapshot);
              return (
                <TableRow key={o.id} data-order-ref={o.reference}>
                  <TableCell className="pl-6 font-mono text-xs font-medium"><Link href={`/admin/operaciones/${o.id}`} className="hover:underline">{o.reference}</Link></TableCell>
                  <TableCell>{ben.name}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(o.send_amount, o.source_currency as "EUR" | "USD" | "CAD")}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(o.receive_amount, o.payout_currency as "VES" | "USDT")}</TableCell>
                  <TableCell><Badge variant={b.variant}>{b.label}</Badge></TableCell>
                  <TableCell className="pr-6 text-xs tabular">{formatMadrid(o.updated_at)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
