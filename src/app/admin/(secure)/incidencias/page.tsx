import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { INCIDENT_CATEGORY, INCIDENT_SEVERITY, INCIDENT_STATUS } from "@/modules/incidents/labels";
import { OpenIncidentForm } from "./forms";

export const metadata = { title: "Incidencias" };

export default async function IncidentsPage({ searchParams }: { searchParams: Promise<{ estado?: string; orden?: string }> }) {
  const access = await requireStaff("incidents.read");
  const { estado = "abiertas", orden = "" } = await searchParams;
  const supabase = await createClient();
  let q = supabase
    .from("incidents")
    .select("id, reference, severity, status, category, title, created_at, updated_at, order_id, remittance_orders(reference)")
    .order("created_at", { ascending: false })
    .limit(200);
  if (estado === "abiertas") q = q.in("status", ["open", "investigating"]);
  else if (estado in INCIDENT_STATUS) q = q.eq("status", estado);
  const { data: rows } = await q;

  return (
    <>
      <PageHeader title="Incidencias" description="Registro y seguimiento de problemas con operaciones, pagos, identidad o tesorería." />
      <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
        <div>
          <form className="mb-4 flex gap-2">
            <NativeSelect name="estado" defaultValue={estado} className="w-56">
              <option value="abiertas">Abiertas y en investigación</option>
              <option value="todas">Todas</option>
              {Object.entries(INCIDENT_STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
            </NativeSelect>
            <Button type="submit" variant="outline">Filtrar</Button>
          </form>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow><TableHead className="pl-6">Incidencia</TableHead><TableHead>Categoría</TableHead><TableHead>Gravedad</TableHead><TableHead>Estado</TableHead><TableHead className="pr-6">Actualizada</TableHead></TableRow>
              </TableHeader>
              <TableBody data-testid="incidents">
                {(rows ?? []).length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">Sin incidencias.</TableCell></TableRow>}
                {(rows ?? []).map((r) => {
                  const st = INCIDENT_STATUS[r.status as keyof typeof INCIDENT_STATUS];
                  const sv = INCIDENT_SEVERITY[r.severity as keyof typeof INCIDENT_SEVERITY];
                  const o = r.remittance_orders as unknown as { reference: string } | null;
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="pl-6">
                        <Link href={`/admin/incidencias/${r.id}`} className="font-medium hover:underline">{r.title}</Link>
                        <p className="text-xs text-muted-foreground"><span className="font-mono">{r.reference}</span>{o && ` · ${o.reference}`}</p>
                      </TableCell>
                      <TableCell className="text-sm">{INCIDENT_CATEGORY[r.category] ?? r.category}</TableCell>
                      <TableCell><Badge variant={sv.variant}>{sv.label}</Badge></TableCell>
                      <TableCell><Badge variant={st.variant}>{st.label}</Badge></TableCell>
                      <TableCell className="pr-6 text-xs tabular">{formatMadrid(r.updated_at)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        </div>
        {can(access, "incidents.manage") && (
          <Card>
            <CardHeader><CardTitle className="text-base">Abrir incidencia</CardTitle></CardHeader>
            <CardContent><OpenIncidentForm orderRef={/^[A-Z0-9-]{6,40}$/.test(orden) ? orden : undefined} /></CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
