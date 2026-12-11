import Link from "next/link";
import { notFound } from "next/navigation";
import { Archive, ArchiveRestore, ArrowLeft, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { maskIdentifier } from "@/lib/crypto";
import { requireUser } from "@/modules/access/guards";
import { describeAccount } from "@/modules/beneficiaries/display";
import { setArchivedAction, updateAliasAction } from "../actions";
import { ChangeAccountForm } from "./change-account-form";

const fmt = (d: string | null) => (d ? new Date(d).toLocaleString("es-ES", { timeZone: "Europe/Madrid", dateStyle: "short", timeStyle: "short" }) : "—");

export default async function BeneficiaryDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  await requireUser(`/cuenta/beneficiarios/${id}`);
  const supabase = await createClient();
  const [{ data: b }, { data: banks }] = await Promise.all([
    supabase
      .from("beneficiaries")
      .select("id, first_name, last_name, alias, document_type, document_last4, is_archived, created_at, beneficiary_accounts(id, version, payout_method, bank_code, account_type, account_last4, pago_movil_phone, crypto_network, wallet_address_hint, is_current, created_at, superseded_at)")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("ve_banks").select("code, name").eq("is_active", true).order("name"),
  ]);
  if (!b) notFound();
  const bankName = new Map((banks ?? []).map((x) => [x.code, x.name]));
  const versions = [...b.beneficiary_accounts].sort((x, y) => y.version - x.version);
  const current = versions.find((v) => v.is_current);

  return (
    <div className="space-y-6">
      <Link href="/cuenta/beneficiarios" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />Beneficiarios
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-navy-950">{b.first_name} {b.last_name}</h1>
          <p className="text-sm text-muted-foreground">{b.document_type}-{maskIdentifier(b.document_last4)} {b.alias && `· ${b.alias}`}</p>
        </div>
        <div className="flex gap-2">
          {b.is_archived ? <Badge variant="muted">Archivado</Badge> : (
            <Button asChild><Link href={`/cuenta/enviar?beneficiario=${b.id}`}><Send />Enviar dinero</Link></Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Cuenta de cobro actual</CardTitle>
          <CardDescription>{current ? describeAccount(current, bankName.get(current.bank_code)) : "Sin cuenta"}</CardDescription>
        </CardHeader>
        {!b.is_archived && (
          <CardContent>
            <ChangeAccountForm beneficiaryId={b.id} banks={banks ?? []} />
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Historial de cuentas</CardTitle>
          <CardDescription>Cada cambio crea una versión nueva; las anteriores se conservan para trazabilidad.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow><TableHead>Versión</TableHead><TableHead>Cuenta</TableHead><TableHead>Desde</TableHead><TableHead>Hasta</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {versions.map((v) => (
                <TableRow key={v.id}>
                  <TableCell>v{v.version} {v.is_current && <Badge variant="success" className="ml-1">Actual</Badge>}</TableCell>
                  <TableCell>{describeAccount(v, bankName.get(v.bank_code))}</TableCell>
                  <TableCell className="tabular">{fmt(v.created_at)}</TableCell>
                  <TableCell className="tabular">{fmt(v.superseded_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Ajustes</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-end justify-between gap-4">
          <form action={updateAliasAction} className="flex items-end gap-2">
            <input type="hidden" name="beneficiaryId" value={b.id} />
            <div className="space-y-1">
              <label htmlFor="alias" className="text-sm font-medium">Alias</label>
              <Input id="alias" name="alias" defaultValue={b.alias ?? ""} maxLength={60} className="w-56" />
            </div>
            <Button type="submit" variant="secondary">Guardar</Button>
          </form>
          <form action={setArchivedAction}>
            <input type="hidden" name="beneficiaryId" value={b.id} />
            <input type="hidden" name="archived" value={b.is_archived ? "false" : "true"} />
            <Button type="submit" variant="ghost">
              {b.is_archived ? <><ArchiveRestore />Restaurar</> : <><Archive />Archivar</>}
            </Button>
          </form>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">Alta: {fmt(b.created_at)}. Para corregir el nombre o el documento del titular, crea un beneficiario nuevo.</p>
    </div>
  );
}
