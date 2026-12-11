import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { maskIdentifier } from "@/lib/crypto";
import { formatMadrid, serverNowMs } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { describeAccount } from "@/modules/beneficiaries/display";

export const metadata = { title: "Beneficiarios" };

export default async function AdminBeneficiaries() {
  await requireStaff("beneficiaries.read");
  const supabase = await createClient();
  const [{ data: rows }, { data: banks }] = await Promise.all([
    supabase
      .from("beneficiaries")
      .select("id, user_id, first_name, last_name, document_type, document_last4, is_archived, created_at, users(email), beneficiary_accounts(payout_method, bank_code, account_type, account_last4, pago_movil_phone, crypto_network, wallet_address_hint, is_current, version, created_at)")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase.from("ve_banks").select("code, name"),
  ]);
  const bankName = new Map((banks ?? []).map((b) => [b.code, b.name]));
  return (
    <>
      <PageHeader title="Beneficiarios" description="Titulares en Venezuela y su cuenta vigente. Datos bancarios cifrados y enmascarados." />
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Titular</TableHead><TableHead>Documento</TableHead><TableHead>Cuenta vigente</TableHead>
              <TableHead>Cambios</TableHead><TableHead>Cliente</TableHead><TableHead className="pr-6">Alta</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(rows ?? []).length === 0 && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">Sin beneficiarios.</TableCell></TableRow>}
            {(rows ?? []).map((b) => {
              const cur = b.beneficiary_accounts.find((a) => a.is_current);
              const owner = b.users as unknown as { email: string } | null;
              const recentChange = cur && cur.version > 1 && serverNowMs() - new Date(cur.created_at).getTime() < 7 * 86400_000;
              return (
                <TableRow key={b.id}>
                  <TableCell className="pl-6 font-medium">{b.first_name} {b.last_name} {b.is_archived && <Badge variant="muted" className="ml-1">Archivado</Badge>}</TableCell>
                  <TableCell>{b.document_type}-{maskIdentifier(b.document_last4)}</TableCell>
                  <TableCell>{cur ? describeAccount(cur, bankName.get(cur.bank_code)) : "—"}</TableCell>
                  <TableCell>{cur && cur.version > 1 ? <Badge variant={recentChange ? "warning" : "muted"}>{cur.version - 1} cambio(s){recentChange ? " · reciente" : ""}</Badge> : "—"}</TableCell>
                  <TableCell>{owner ? <Link href={`/admin/clientes/${b.user_id}`} className="hover:underline">{owner.email}</Link> : "—"}</TableCell>
                  <TableCell className="pr-6 text-xs">{formatMadrid(b.created_at)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
