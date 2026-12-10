import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { INCIDENT_CATEGORY, INCIDENT_SEVERITY, INCIDENT_STATUS } from "@/modules/incidents/labels";
import { UpdateIncidentForm } from "../forms";

export const metadata = { title: "Incidencia" };

const EVENT_LABEL: Record<string, string> = { opened: "Abierta", note: "Nota", status: "Cambio de estado", assigned: "Asignada a" };

export default async function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const access = await requireStaff("incidents.read");
  const supabase = await createClient();
  const [{ data: i }, { data: events }] = await Promise.all([
    supabase.from("incidents").select("*, remittance_orders(reference)").eq("id", id).maybeSingle(),
    supabase.from("incident_events").select("id, kind, body, from_status, to_status, created_by, created_at").eq("incident_id", id).order("id"),
  ]);
  if (!i) notFound();
  const ids = [...new Set([i.opened_by, i.assigned_to, ...(events ?? []).map((e) => e.created_by)].filter(Boolean))] as string[];
  const [{ data: people }, { data: staffRows }] = await Promise.all([
    supabase.from("users").select("id, email").in("id", ids),
    supabase.from("users").select("id, email").eq("account_type", "staff").eq("status", "active").order("email"),
  ]);
  const who = (u: string | null) => people?.find((p) => p.id === u)?.email ?? "—";
  const st = INCIDENT_STATUS[i.status as keyof typeof INCIDENT_STATUS];
  const sv = INCIDENT_SEVERITY[i.severity as keyof typeof INCIDENT_SEVERITY];
  const o = i.remittance_orders as unknown as { reference: string } | null;

  return (
    <>
      <Link href="/admin/incidencias" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Incidencias</Link>
      <PageHeader
        title={i.title}
        description={`${i.reference} · ${INCIDENT_CATEGORY[i.category] ?? i.category} · abierta ${formatMadrid(i.created_at)} por ${who(i.opened_by)}`}
        actions={<div className="flex gap-2"><Badge variant={sv.variant}>{sv.label}</Badge><Badge variant={st.variant} data-testid="incident-status">{st.label}</Badge></div>}
      />
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Descripción</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p className="whitespace-pre-wrap">{i.description}</p>
              {o && <p>Operación: <Link href={`/admin/operaciones/${i.order_id}`} className="font-mono text-navy-800 hover:underline">{o.reference}</Link></p>}
              {i.resolution && <p className="rounded-md bg-success-soft p-2 text-success"><strong>Resolución:</strong> {i.resolution}</p>}
              <p className="text-xs text-muted-foreground">Responsable: {who(i.assigned_to)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Historial (inmutable)</CardTitle></CardHeader>
            <CardContent>
              <ol className="space-y-3 text-sm" data-testid="incident-events">
                {(events ?? []).map((e) => (
                  <li key={e.id} className="border-l-2 pl-3">
                    <p className="font-medium">
                      {EVENT_LABEL[e.kind] ?? e.kind}
                      {e.kind === "status" && e.to_status && `: ${INCIDENT_STATUS[e.to_status as keyof typeof INCIDENT_STATUS].label}`}
                    </p>
                    {e.body && <p className="whitespace-pre-wrap text-muted-foreground">{e.body}</p>}
                    <p className="text-xs text-muted-foreground">{formatMadrid(e.created_at)} · {who(e.created_by)}</p>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
        {can(access, "incidents.manage") && i.status !== "closed" && (
          <Card>
            <CardHeader><CardTitle className="text-base">Actualizar</CardTitle></CardHeader>
            <CardContent><UpdateIncidentForm id={i.id} status={i.status as keyof typeof INCIDENT_STATUS} staff={staffRows ?? []} /></CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
