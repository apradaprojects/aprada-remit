import Link from "next/link";
import { ArrowRight, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/money";
import { formatMadrid } from "@/lib/time";
import { requireUser } from "@/modules/access/guards";
import { describeSnapshot, type BeneficiarySnapshot } from "@/modules/orders/display";
import { statusBadge } from "@/modules/orders/status";

export const metadata = { title: "Operaciones" };

export default async function OrdersPage() {
  await requireUser("/cuenta/operaciones");
  const supabase = await createClient();
  const { data: orders } = await supabase
    .from("remittance_orders")
    .select("id, reference, status, source_currency, send_amount, receive_amount, payout_currency, payment_method, beneficiary_snapshot, created_at")
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-navy-950">Operaciones</h1>
          <p className="text-sm text-muted-foreground">Tus envíos y su estado en tiempo real.</p>
        </div>
        <Button asChild><Link href="/cuenta/enviar"><Send />Nuevo envío</Link></Button>
      </div>
      {(orders ?? []).length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Todavía no has hecho ningún envío.</CardContent></Card>
      ) : (
        <ul className="space-y-2" data-testid="orders-list">
          {orders!.map((o) => {
            const b = statusBadge(o.status);
            const ben = describeSnapshot(o.beneficiary_snapshot as BeneficiarySnapshot);
            return (
              <li key={o.id}>
                <Link href={`/cuenta/operaciones/${o.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4 hover:border-navy-300">
                  <div className="min-w-0">
                    <p className="font-medium">{ben.name}</p>
                    <p className="text-xs text-muted-foreground">{o.reference} · {formatMadrid(o.created_at)}</p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="font-semibold tabular">{formatMoney(o.receive_amount, o.payout_currency as "VES" | "USDT")}</p>
                      <p className="text-xs text-muted-foreground tabular">{formatMoney(o.send_amount, o.source_currency as "EUR" | "USD" | "CAD")}</p>
                    </div>
                    <Badge variant={b.variant}>{b.label}</Badge>
                    <ArrowRight className="size-4 text-muted-foreground" />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
