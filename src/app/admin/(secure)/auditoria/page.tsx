import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";

export const metadata = { title: "Auditoría" };

export default async function AuditPage() {
  await requireStaff("audit.read");
  const supabase = await createClient();
  const { data: logs } = await supabase
    .from("audit_logs")
    .select("id, occurred_at, actor_id, actor_kind, action, entity_table, entity_id, changed_fields")
    .order("occurred_at", { ascending: false })
    .limit(200);

  const actorIds = [...new Set((logs ?? []).map((l) => l.actor_id).filter(Boolean))] as string[];
  const { data: actors } = actorIds.length
    ? await supabase.from("users").select("id, email").in("id", actorIds)
    : { data: [] as { id: string; email: string }[] };
  const emailOf = new Map((actors ?? []).map((a) => [a.id, a.email]));

  return (
    <>
      <PageHeader
        title="Registro de auditoría"
        description="Últimos 200 eventos. Registro de solo inserción: no puede modificarse ni borrarse, tampoco por un superadministrador."
      />
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fecha (Madrid)</TableHead>
              <TableHead>Autor</TableHead>
              <TableHead>Acción</TableHead>
              <TableHead>Entidad</TableHead>
              <TableHead>Campos modificados</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(logs ?? []).map((l) => (
              <TableRow key={l.id}>
                <TableCell className="tabular text-muted-foreground">
                  {new Date(l.occurred_at).toLocaleString("es-ES", { timeZone: "Europe/Madrid" })}
                </TableCell>
                <TableCell>
                  <span className="mr-2">{l.actor_id ? (emailOf.get(l.actor_id) ?? l.actor_id.slice(0, 8)) : "Sistema"}</span>
                  <Badge variant={l.actor_kind === "staff" ? "secondary" : l.actor_kind === "system" ? "muted" : "outline"}>{l.actor_kind}</Badge>
                </TableCell>
                <TableCell className="font-medium">{l.action}</TableCell>
                <TableCell className="text-muted-foreground">
                  {l.entity_table}
                  {l.entity_id && <span className="ml-1 font-mono text-xs">#{String(l.entity_id).slice(0, 8)}</span>}
                </TableCell>
                <TableCell className="max-w-sm truncate text-xs text-muted-foreground">{(l.changed_fields ?? []).join(", ")}</TableCell>
              </TableRow>
            ))}
            {!logs?.length && (
              <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground">Sin eventos.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
