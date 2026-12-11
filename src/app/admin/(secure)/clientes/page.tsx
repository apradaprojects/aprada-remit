import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { KYC_TONE, type KycStatus } from "@/modules/kyc/status";

export const metadata = { title: "Clientes" };

const KYC_LABEL: Record<KycStatus, string> = {
  not_started: "Sin iniciar", pending: "Pendiente", in_review: "En revisión", approved: "Verificado", rejected: "Rechazado", expired: "Caducado",
};

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; kyc?: string }> }) {
  await requireStaff("clients.read");
  const { q = "", kyc = "" } = await searchParams;
  const supabase = await createClient();
  let query = supabase
    .from("users")
    .select("id, email, status, kyc_status, is_express, created_at, user_profiles(first_name, last_name, country_of_residence)")
    .eq("account_type", "client")
    .order("created_at", { ascending: false })
    .limit(100);
  const term = q.trim().replace(/[%_,()]/g, "");
  if (term) query = query.ilike("email", `%${term}%`);
  if (kyc in KYC_LABEL) query = query.eq("kyc_status", kyc);
  const [{ data: clients }, { count: pending }] = await Promise.all([
    query,
    supabase.from("users").select("id", { count: "exact", head: true }).eq("account_type", "client").in("kyc_status", ["pending", "in_review"]),
  ]);

  return (
    <>
      <PageHeader
        title="Clientes"
        description="Altas, estado de cuenta y verificación de identidad."
        actions={pending ? <Button asChild variant="secondary"><Link href="/admin/clientes?kyc=pending">{pending} verificaciones pendientes</Link></Button> : null}
      />
      <form className="mb-4 flex flex-wrap gap-2">
        <Input name="q" defaultValue={q} placeholder="Buscar por email" className="w-64" />
        <NativeSelect name="kyc" defaultValue={kyc} className="w-48">
          <option value="">Todos los estados</option>
          {Object.entries(KYC_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </NativeSelect>
        <Button type="submit" variant="outline">Filtrar</Button>
      </form>
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Cliente</TableHead><TableHead>Email</TableHead><TableHead>País</TableHead>
              <TableHead>Verificación</TableHead><TableHead>Cuenta</TableHead><TableHead className="pr-6">Alta</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(clients ?? []).length === 0 && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">Sin resultados.</TableCell></TableRow>}
            {(clients ?? []).map((c) => {
              const p = c.user_profiles as unknown as { first_name: string; last_name: string; country_of_residence: string | null } | null;
              const k = c.kyc_status as KycStatus;
              return (
                <TableRow key={c.id}>
                  <TableCell className="pl-6 font-medium"><Link href={`/admin/clientes/${c.id}`} className="hover:underline">{p ? `${p.first_name} ${p.last_name}` : "—"}</Link>{c.is_express && <Badge variant="secondary" className="ml-2">Exprés</Badge>}</TableCell>
                  <TableCell>{c.email}</TableCell>
                  <TableCell>{p?.country_of_residence ?? "—"}</TableCell>
                  <TableCell><Badge variant={KYC_TONE[k]}>{KYC_LABEL[k]}</Badge></TableCell>
                  <TableCell>{c.status === "active" ? "Activa" : c.status}</TableCell>
                  <TableCell className="pr-6 text-xs tabular">{formatMadrid(c.created_at)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
