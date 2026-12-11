import Link from "next/link";
import { ChevronRight, Plus, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/modules/access/guards";
import { describeAccount } from "@/modules/beneficiaries/display";

export default async function BeneficiariesPage({ searchParams }: { searchParams: Promise<{ archivados?: string }> }) {
  await requireUser("/cuenta/beneficiarios");
  const showArchived = (await searchParams).archivados === "1";
  const supabase = await createClient();
  const [{ data: rows }, { data: banks }] = await Promise.all([
    supabase
      .from("beneficiaries")
      .select("id, first_name, last_name, alias, document_type, document_last4, is_archived, beneficiary_accounts(payout_method, bank_code, account_type, account_last4, pago_movil_phone, crypto_network, wallet_address_hint, is_current, version)")
      .eq("is_archived", showArchived)
      .order("created_at", { ascending: false }),
    supabase.from("ve_banks").select("code, name"),
  ]);
  const bankName = new Map((banks ?? []).map((b) => [b.code, b.name]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-navy-950">Beneficiarios</h1>
          <p className="text-sm text-muted-foreground">Personas que reciben tu dinero en Venezuela.</p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href={showArchived ? "/cuenta/beneficiarios" : "/cuenta/beneficiarios?archivados=1"}>{showArchived ? "Ver activos" : "Ver archivados"}</Link>
          </Button>
          <Button asChild><Link href="/cuenta/beneficiarios/nuevo"><Plus />Nuevo beneficiario</Link></Button>
        </div>
      </div>

      {!rows?.length ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Users className="size-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">{showArchived ? "No tienes beneficiarios archivados." : "Aún no tienes beneficiarios."}</p>
          </CardContent>
        </Card>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map((b) => {
            const current = b.beneficiary_accounts.find((a) => a.is_current);
            return (
              <li key={b.id}>
                <Link href={`/cuenta/beneficiarios/${b.id}`} className="flex items-center justify-between gap-3 rounded-xl border bg-white p-4 transition hover:border-navy-300">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-navy-950">
                      {b.first_name} {b.last_name} {b.alias && <span className="font-normal text-muted-foreground">· {b.alias}</span>}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {current ? describeAccount(current, bankName.get(current.bank_code)) : "Sin cuenta"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {current && current.version > 1 && <Badge variant="muted">v{current.version}</Badge>}
                    <ChevronRight className="size-4 text-muted-foreground" />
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
