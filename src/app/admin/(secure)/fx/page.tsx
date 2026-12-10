import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { Info } from "lucide-react";

export const metadata = { title: "FX Control" };

const STATUS = {
  available: { label: "Disponible", variant: "success" },
  stale: { label: "Dato antiguo", variant: "warning" },
  disconnected: { label: "Desconectada", variant: "destructive" },
  error: { label: "Error de consulta", variant: "destructive" },
  manual: { label: "Carga manual", variant: "muted" },
} as const;

export default async function FxControlPage() {
  await requireStaff("fx.read");
  const supabase = await createClient();
  const { data: sources } = await supabase
    .from("exchange_sources")
    .select("code, name, kind, base_currency, quote_currency, fetch_method, status, reliability_score, last_success_at, stale_after_minutes, terms_verified, notes")
    .order("display_order");

  return (
    <>
      <PageHeader title="FX CONTROL" description="Referencias cambiarias externas. Separadas de las tasas comerciales APRADA." />
      <Alert variant="info" className="mb-6">
        <Info />
        <AlertTitle>Ninguna fuente se consulta automáticamente todavía</AlertTitle>
        <AlertDescription>
          Cada fuente tendrá su adaptador independiente en la Fase 5, solo si existe API oficial o documentada y sus términos
          lo permiten. Si una fuente falla, nunca se sustituye su valor por el de otra.
        </AlertDescription>
      </Alert>
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fuente</TableHead>
              <TableHead>Par</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Método</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Último dato</TableHead>
              <TableHead className="text-right">Fiabilidad</TableHead>
              <TableHead>Notas</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(sources ?? []).map((s) => {
              const st = STATUS[s.status as keyof typeof STATUS];
              return (
                <TableRow key={s.code}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell className="tabular">{s.base_currency}/{s.quote_currency}</TableCell>
                  <TableCell className="capitalize">{s.kind}</TableCell>
                  <TableCell>{s.fetch_method}</TableCell>
                  <TableCell><Badge variant={st.variant}>{st.label}</Badge></TableCell>
                  <TableCell className="text-muted-foreground">
                    {s.last_success_at ? new Date(s.last_success_at).toLocaleString("es-ES", { timeZone: "Europe/Madrid" }) : "Sin datos"}
                  </TableCell>
                  <TableCell className="tabular text-right">{Math.round(Number(s.reliability_score) * 100)} %</TableCell>
                  <TableCell className="max-w-xs truncate text-xs text-muted-foreground" title={s.notes ?? ""}>{s.notes}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
