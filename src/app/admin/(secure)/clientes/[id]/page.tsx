import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Eye, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { maskIdentifier } from "@/lib/crypto";
import { formatMadrid, serverNowMs } from "@/lib/time";
import { PROFILE_DOCUMENT_TYPES } from "@/lib/countries";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { KYC_TONE, type KycStatus } from "@/modules/kyc/status";
import { KYC_FILE_LABELS, type KycFileKind } from "@/modules/kyc/files";
import { describeAccount } from "@/modules/beneficiaries/display";
import { ReviewForm } from "./review-form";

export const metadata = { title: "Cliente" };

export default async function ClientDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const access = await requireStaff("clients.read");
  const supabase = await createClient();
  const [{ data: u }, { data: p }, { data: vers }, { data: bens }] = await Promise.all([
    supabase.from("users").select("id, email, status, kyc_status, account_type, created_at, is_express, kyc_valid_until").eq("id", id).eq("account_type", "client").maybeSingle(),
    supabase.from("user_profiles").select("first_name, last_name, phone, country_of_residence, address_line1, address_line2, city, postal_code, region, document_type, document_country, document_last4, date_of_birth, terms_version, terms_accepted_at").eq("user_id", id).maybeSingle(),
    supabase.from("identity_verifications").select("id, status, submitted_at, reviewed_at, reviewed_by, rejection_reason, document_type, document_country, metadata").eq("user_id", id).order("submitted_at", { ascending: false }),
    supabase.from("beneficiaries").select("id, first_name, last_name, is_archived, beneficiary_accounts(payout_method, bank_code, account_type, account_last4, pago_movil_phone, crypto_network, wallet_address_hint, is_current, version)").eq("user_id", id),
  ]);
  if (!u) notFound();
  const kyc = u.kyc_status as KycStatus;
  const canReview = can(access, "kyc.review");
  const age = p?.date_of_birth ? Math.floor((serverNowMs() - new Date(p.date_of_birth).getTime()) / (365.25 * 86400_000)) : null;

  return (
    <>
      <Link href="/admin/clientes" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Clientes</Link>
      <PageHeader title={p ? `${p.first_name} ${p.last_name}` : u.email} description={`${u.email} · alta ${formatMadrid(u.created_at)}`} actions={
        <div className="flex items-center gap-2">
          {u.is_express && <Badge variant="secondary" title={u.kyc_valid_until ? `Verificación válida hasta ${formatMadrid(u.kyc_valid_until)}` : undefined}>Envío exprés</Badge>}
          <Badge variant={KYC_TONE[kyc]}>KYC: {kyc}</Badge>
          <Button asChild size="sm" variant="secondary"><Link href={`/admin/clientes/${id}/vista`}><Eye />Ver como el cliente</Link></Button>
        </div>
      } />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Perfil</CardTitle><CardDescription>Los identificadores se muestran enmascarados.</CardDescription></CardHeader>
          <CardContent>
            <dl className="divide-y text-sm">
              {[
                ["Teléfono", p?.phone ?? "—"],
                ["Residencia", p?.country_of_residence ?? "—"],
                ["Dirección", [p?.address_line1, p?.address_line2, p?.postal_code, p?.city, p?.region].filter(Boolean).join(", ") || "—"],
                ["Documento", p?.document_type ? `${PROFILE_DOCUMENT_TYPES[p.document_type as keyof typeof PROFILE_DOCUMENT_TYPES] ?? p.document_type} · ${p.document_country} ${maskIdentifier(p.document_last4)}` : "—"],
                ["Nacimiento", p?.date_of_birth ? `${new Date(p.date_of_birth).toLocaleDateString("es-ES")} (${age} años)` : "—"],
                ["Términos", p?.terms_accepted_at ? `${p.terms_version} · ${formatMadrid(p.terms_accepted_at)}` : "—"],
                ["Estado de cuenta", u.status],
              ].map(([k, v]) => (
                <div key={k} className="grid grid-cols-[9rem_1fr] gap-3 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
              ))}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Verificaciones de identidad</CardTitle><CardDescription>Revisión manual (DEMO). Preparado para un proveedor KYC externo.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            {(vers ?? []).length === 0 && <p className="text-sm text-muted-foreground">El cliente aún no ha enviado documentación.</p>}
            {(vers ?? []).map((v) => {
              const files = ((v.metadata as { files?: Array<{ kind: KycFileKind; path?: string; deleted_at?: string }> })?.files ?? []);
              const open = v.status === "pending" || v.status === "in_review";
              return (
                <div key={v.id} className="space-y-3 rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <Badge variant={KYC_TONE[v.status as KycStatus]}>{v.status}</Badge>
                    <span className="text-xs text-muted-foreground">Enviada {formatMadrid(v.submitted_at)}{v.reviewed_at && ` · resuelta ${formatMadrid(v.reviewed_at)}`}</span>
                  </div>
                  {v.rejection_reason && <p className="text-sm text-destructive">Motivo: {v.rejection_reason}</p>}
                  {canReview && (
                    <ul className="flex flex-wrap gap-2">
                      {files.map((f) => !f.path ? (
                        <li key={`${f.kind}-deleted`} className="inline-flex items-center gap-1.5 rounded-md border border-dashed px-2.5 py-1.5 text-xs text-muted-foreground">
                          {KYC_FILE_LABELS[f.kind] ?? f.kind}: eliminada tras la verificación{f.deleted_at ? ` (${formatMadrid(f.deleted_at)})` : ""}
                        </li>
                      ) : (
                        <li key={f.path}>
                          <a href={`/api/admin/kyc-file?path=${encodeURIComponent(f.path)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs hover:bg-navy-50">
                            <FileText className="size-3.5" />{KYC_FILE_LABELS[f.kind] ?? f.kind}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                  {open && canReview && <ReviewForm verificationId={v.id} status={v.status} />}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle>Beneficiarios</CardTitle></CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-6">Titular</TableHead><TableHead>Cuenta actual</TableHead><TableHead>Versión</TableHead><TableHead className="pr-6">Estado</TableHead></TableRow></TableHeader>
            <TableBody>
              {(bens ?? []).length === 0 && <TableRow><TableCell colSpan={4} className="py-6 text-center text-muted-foreground">Sin beneficiarios.</TableCell></TableRow>}
              {(bens ?? []).map((b) => {
                const cur = b.beneficiary_accounts.find((a) => a.is_current);
                return (
                  <TableRow key={b.id}>
                    <TableCell className="pl-6">{b.first_name} {b.last_name}</TableCell>
                    <TableCell>{cur ? describeAccount(cur) : "—"}</TableCell>
                    <TableCell>v{cur?.version ?? "—"}</TableCell>
                    <TableCell className="pr-6">{b.is_archived ? <Badge variant="muted">Archivado</Badge> : <Badge variant="success">Activo</Badge>}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
