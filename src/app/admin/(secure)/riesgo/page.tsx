import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { RISK_RULES, RISK_SEVERITY, RISK_STATUS } from "@/modules/risk/labels";
import { RiskReviewForm } from "./review-form";

export const metadata = { title: "Alertas de riesgo" };

export default async function RiskPage({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  const access = await requireStaff("risk.read");
  const { estado = "open" } = await searchParams;
  const supabase = await createClient();
  let query = supabase
    .from("risk_alerts")
    .select("id, reference, rule, severity, status, summary, created_at, reviewed_at, review_note, incident_id, user_id, order_id, remittance_orders(reference), users:user_id(email)")
    .order("created_at", { ascending: false })
    .limit(200);
  if (["open", "dismissed", "confirmed"].includes(estado)) query = query.eq("status", estado);
  const { data: rows } = await query;
  const manage = can(access, "risk.manage");

  return (
    <>
      <PageHeader title="Alertas de riesgo" description="Señales automáticas de posible fraude o blanqueo. Las de gravedad alta bloquean el pago hasta que alguien las revise." />
      <Alert variant="info" className="mb-4">
        <AlertDescription>
          Las alertas no se borran. Cada revisión queda firmada con su motivo. Si confirmas una alerta alta, el pago sigue
          bloqueado; para continuar hay que resolver la incidencia y, si procede, reembolsar al cliente.
        </AlertDescription>
      </Alert>
      <div className="mb-4 flex gap-2 text-sm">
        {(["open", "confirmed", "dismissed", "todas"] as const).map((s) => (
          <Link key={s} href={`/admin/riesgo?estado=${s}`} className={`rounded-md px-3 py-1 ${estado === s ? "bg-navy-950 text-white" : "bg-white text-navy-900 ring-1 ring-border"}`}>
            {s === "todas" ? "Todas" : RISK_STATUS[s].label}
          </Link>
        ))}
      </div>
      <Card className="py-0">
        <Table data-testid="risk-table">
          <TableHeader>
            <TableRow><TableHead>Alerta</TableHead><TableHead>Regla</TableHead><TableHead>Cliente / operación</TableHead><TableHead>Gravedad</TableHead><TableHead>Estado</TableHead><TableHead className="text-right">Revisión</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {(rows ?? []).map((r) => {
              const rule = RISK_RULES[r.rule] ?? { label: r.rule, help: "" };
              const ord = r.remittance_orders as unknown as { reference: string } | null;
              const user = r.users as unknown as { email: string } | null;
              return (
                <TableRow key={r.id} data-rule={r.rule} data-status={r.status}>
                  <TableCell className="align-top">
                    <div className="font-mono text-xs">{r.reference}</div>
                    <div className="text-xs text-muted-foreground">{formatMadrid(r.created_at)}</div>
                  </TableCell>
                  <TableCell className="min-w-56 max-w-72 whitespace-normal align-top">
                    <div className="font-medium" title={rule.help}>{rule.label}</div>
                    <div className="text-xs text-muted-foreground">{r.summary}</div>
                  </TableCell>
                  <TableCell className="max-w-56 whitespace-normal break-all align-top text-sm">
                    {user?.email && (can(access, "clients.read") ? <Link href={`/admin/clientes/${r.user_id}`} className="hover:underline">{user.email}</Link> : user.email)}
                    {ord && <div><Link href={`/admin/operaciones/${r.order_id}`} className="text-xs text-brand-700 hover:underline">{ord.reference}</Link></div>}
                  </TableCell>
                  <TableCell className="align-top"><Badge variant={RISK_SEVERITY[r.severity as keyof typeof RISK_SEVERITY].variant}>{RISK_SEVERITY[r.severity as keyof typeof RISK_SEVERITY].label}</Badge></TableCell>
                  <TableCell className="align-top">
                    <Badge variant={RISK_STATUS[r.status as keyof typeof RISK_STATUS].variant}>{RISK_STATUS[r.status as keyof typeof RISK_STATUS].label}</Badge>
                    {r.incident_id && <div><Link href={`/admin/incidencias/${r.incident_id}`} className="text-xs text-brand-700 hover:underline">Incidencia</Link></div>}
                  </TableCell>
                  <TableCell className="align-top text-right">
                    {r.status === "open" && manage ? <RiskReviewForm id={r.id} /> : (
                      <div className="max-w-64 text-right text-xs text-muted-foreground">{r.review_note}{r.reviewed_at && <div>{formatMadrid(r.reviewed_at)}</div>}</div>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
            {(rows ?? []).length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">No hay alertas en este estado.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
