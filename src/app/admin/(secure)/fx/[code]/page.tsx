import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid, serverNowMs, toMadridLocalInput } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { fmtPct, fmtRate } from "@/modules/reports/summary";
import { FxHistoryChart } from "../fx-chart";
import { ObservationForm, SourceConfigForm } from "../forms";
import { KIND_LABEL, METHOD_LABEL, displayStatus, type FxOverviewRow } from "../labels";

export const metadata = { title: "Fuente FX" };

export default async function FxSourcePage({ params }: { params: Promise<{ code: string }> }) {
  const access = await requireStaff("fx.read");
  const { code } = await params;
  if (!/^[a-z0-9_]{2,40}$/.test(code)) notFound();
  const supabase = await createClient();
  const { data: overview } = await supabase.rpc("admin_fx_overview");
  const s = ((overview ?? []) as FxOverviewRow[]).find((r) => r.code === code);
  if (!s) notFound();
  const { data: src } = await supabase.from("exchange_sources").select("id").eq("code", code).single();
  const [{ data: history }, { data: obs }] = await Promise.all([
    supabase.from("exchange_rate_history").select("rate_date, open_value, close_value, min_value, max_value, observation_count")
      .eq("source_id", src!.id).order("rate_date", { ascending: false }).limit(90),
    supabase.from("exchange_rate_observations")
      .select("id, outcome, value, observed_at, fetched_at, method, error_message, raw_payload, recorded_by, users:recorded_by(email)")
      .eq("source_id", src!.id).order("fetched_at", { ascending: false }).limit(50),
  ]);
  const chart = [...(history ?? [])].reverse().map((h) => ({
    day: h.rate_date.slice(5).split("-").reverse().join("/"),
    close: Number(h.close_value),
    range: [Number(h.min_value), Number(h.max_value)] as [number, number],
  }));
  const st = displayStatus(s);
  const canManage = can(access, "fx.manage");
  const automated = s.fetch_method !== "manual";

  return (
    <>
      <Link href="/admin/fx" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />FX CONTROL</Link>
      <PageHeader
        title={s.name}
        description={`${s.base_currency}/${s.quote_currency} · ${KIND_LABEL[s.kind] ?? s.kind} · ${METHOD_LABEL[s.fetch_method] ?? s.fetch_method}`}
        actions={<Badge variant={st.variant}>{st.label}</Badge>}
      />
      <div className="mb-6 grid gap-4 md:grid-cols-3">
        <Card><CardHeader><CardDescription>Último valor</CardDescription><CardTitle className="tabular text-2xl" data-testid="fx-last-value">{fmtRate(s.last_value)}</CardTitle></CardHeader>
          <CardContent className="text-sm text-muted-foreground">{s.last_observed_at ? formatMadrid(s.last_observed_at) : "Sin datos"}</CardContent></Card>
        <Card><CardHeader><CardDescription>Variación frente al dato anterior</CardDescription><CardTitle className="tabular text-2xl">{fmtPct(s.change_percent)}</CardTitle></CardHeader>
          <CardContent className="text-sm text-muted-foreground">Anterior: {fmtRate(s.previous_value)}</CardContent></Card>
        <Card><CardHeader><CardDescription>Consulta</CardDescription><CardTitle className="text-base">{automated ? `Automática cada ${s.refresh_interval_minutes} min` : "Carga manual"}</CardTitle></CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Antiguo tras {s.stale_after_minutes} min · términos {s.terms_verified ? "verificados" : "sin verificar"}
            {s.docs_url && <> · <a href={s.docs_url} target="_blank" rel="noopener noreferrer" className="text-brand-700 hover:underline">documentación</a></>}
          </CardContent></Card>
      </div>
      {s.notes && <p className="mb-6 text-sm text-muted-foreground">{s.notes}</p>}

      <Card className="mb-6">
        <CardHeader><CardTitle>Histórico diario</CardTitle><CardDescription>Cierre y rango por día (hora de Madrid), últimos 90 días con datos.</CardDescription></CardHeader>
        <CardContent>{chart.length > 0 ? <FxHistoryChart data={chart} /> : <p className="text-sm text-muted-foreground">Todavía no hay datos.</p>}</CardContent>
      </Card>

      {canManage && (
        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>Registrar dato manual</CardTitle>
              <CardDescription>{automated ? "Fuente automática: la carga manual exige una nota que la justifique." : "Copia el valor publicado con su fecha y hora."}</CardDescription></CardHeader>
            <CardContent><ObservationForm sources={[]} fixedSource={s.code} defaultAt={toMadridLocalInput(new Date(serverNowMs()))} /></CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Configuración</CardTitle><CardDescription>Cada cambio queda en la auditoría.</CardDescription></CardHeader>
            <CardContent><SourceConfigForm s={{ ...s, reliability_score: Number(s.reliability_score), automated }} /></CardContent>
          </Card>
        </div>
      )}

      <Card className="py-0">
        <Table data-testid="fx-observations">
          <TableHeader>
            <TableRow><TableHead>Registrado</TableHead><TableHead>Fecha del dato</TableHead><TableHead className="text-right">Valor</TableHead><TableHead>Origen</TableHead><TableHead>Detalle</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {(obs ?? []).map((o) => {
              const by = (o.users as unknown as { email: string } | null)?.email;
              const note = (o.raw_payload as { note?: string } | null)?.note;
              return (
                <TableRow key={o.id}>
                  <TableCell className="text-muted-foreground">{formatMadrid(o.fetched_at)}</TableCell>
                  <TableCell>{o.observed_at ? formatMadrid(o.observed_at) : "—"}</TableCell>
                  <TableCell className="tabular text-right">{o.outcome === "ok" ? fmtRate(o.value) : <Badge variant="destructive">Error</Badge>}</TableCell>
                  <TableCell>{o.method === "manual" ? `Manual${by ? ` · ${by}` : ""}` : (METHOD_LABEL[o.method] ?? o.method)}</TableCell>
                  <TableCell className="max-w-72 truncate text-xs text-muted-foreground" title={o.error_message ?? note ?? ""}>{o.error_message ?? note ?? ""}</TableCell>
                </TableRow>
              );
            })}
            {(obs ?? []).length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Sin observaciones.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
