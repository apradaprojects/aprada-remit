import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, Download } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { emailProvider } from "@/modules/reports/email";
import {
  FRESHNESS_LABEL, fmtAge, fmtAmount, fmtDate, fmtDateTime, fmtPct, fmtRate, type DailyReportSummary,
} from "@/modules/reports/summary";
import { GenerateForm, SendForm } from "../forms";
import { REPORT_STATUS } from "../labels";

export const metadata = { title: "Informe diario" };

export default async function ReportPage({ params }: { params: Promise<{ fecha: string }> }) {
  const access = await requireStaff("reports.read");
  const { fecha } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) notFound();
  const supabase = await createClient();
  const { data: r } = await supabase.from("daily_fx_reports").select("*").eq("report_date", fecha).maybeSingle();
  if (!r || !r.summary) notFound();
  const s = r.summary as DailyReportSummary;
  const st = REPORT_STATUS[r.status as keyof typeof REPORT_STATUS];
  const manage = can(access, "reports.manage");

  return (
    <>
      <Link href="/admin/informes" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Informes</Link>
      <PageHeader
        title={`Informe de divisas · ${fmtDate(s.report_date)}`}
        description={`Datos hasta ${fmtDateTime(s.cutoff)} · generado ${fmtDateTime(s.generated_at)}${r.emailed_at ? ` · enviado ${formatMadrid(r.emailed_at)} a ${(r.emailed_to ?? []).length} destinatario(s)` : ""}`}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <Badge variant={st.variant} className="mt-2">{st.label}</Badge>
            <Button asChild variant="outline"><a href={`/api/admin/reports/${r.id}/pdf`} data-testid="report-pdf"><Download />PDF</a></Button>
            {manage && r.status !== "sent" && <GenerateForm date={fecha} label="Regenerar" />}
            {manage && <SendForm reportId={r.id} disabledReason={emailProvider() ? undefined : "No hay proveedor de correo configurado"} />}
          </div>
        }
      />
      {r.error && r.status !== "sent" && <Alert variant="warning" className="mb-6"><AlertDescription>{r.error}</AlertDescription></Alert>}

      <Card className="mb-6" data-testid="report-alerts">
        <CardHeader><CardTitle>Alertas</CardTitle></CardHeader>
        <CardContent>
          {s.alerts.length === 0 ? <p className="text-sm text-muted-foreground">Sin alertas.</p> : (
            <ul className="space-y-1 text-sm">{s.alerts.map((a) => <li key={a} className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />{a}</li>)}</ul>
          )}
        </CardContent>
      </Card>

      <div className="mb-6 grid gap-6 md:grid-cols-2" data-testid="report-proposals">
        {(["EUR", "USD", "CAD"] as const).map((c) => {
          const p = s.proposals[c];
          return (
            <Card key={c}>
              <CardHeader>
                <CardDescription>Tasa propuesta {c}/VES</CardDescription>
                <CardTitle className="tabular text-3xl">{p?.status === "proposed" ? fmtRate(p.rate) : "Sin propuesta"}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm text-muted-foreground">
                {p?.status === "proposed" ? (
                  <>
                    <p>Referencia {p.source}: {fmtRate(p.reference_value)} ({fmtDateTime(p.reference_observed_at)}) · margen {fmtAmount(p.margin_percent)} %</p>
                    <p>Tasa activa: {p.active_rate != null ? `${fmtRate(p.active_rate)} (propuesta ${fmtPct(p.vs_active_percent)})` : "ninguna"}</p>
                    <p>Escenarios: {p.scenarios.map((x) => `${fmtAmount(x.margin_percent)} % → ${fmtRate(x.rate)}`).join(" · ")}</p>
                  </>
                ) : <p>{p?.reason ?? "Sin configurar."}</p>}
              </CardContent>
            </Card>
          );
        })}
      </div>
      <Alert variant="info" className="mb-6">
        <AlertTitle>La propuesta no cambia ninguna tasa</AlertTitle>
        <AlertDescription>
          Para aplicarla hay que crear la tasa en <Link href="/admin/tasas" className="underline">Tasas</Link> y activarla con el permiso correspondiente.
        </AlertDescription>
      </Alert>

      <Card className="mb-6 py-0">
        <Table data-testid="report-sources">
          <TableHeader>
            <TableRow><TableHead>Fuente</TableHead><TableHead>Par</TableHead><TableHead className="text-right">Valor</TableHead><TableHead className="text-right">24 h</TableHead><TableHead className="text-right">Mín. 7 d</TableHead><TableHead className="text-right">Máx. 7 d</TableHead><TableHead className="text-right">Antigüedad</TableHead><TableHead>Estado</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {s.sources.map((x) => (
              <TableRow key={x.code}>
                <TableCell className="font-medium">{x.name}</TableCell>
                <TableCell className="tabular">{x.base}/{x.quote}</TableCell>
                <TableCell className="tabular text-right">{fmtRate(x.value)}</TableCell>
                <TableCell className="tabular text-right">{fmtPct(x.change_24h_percent)}</TableCell>
                <TableCell className="tabular text-right">{fmtRate(x.min7)}</TableCell>
                <TableCell className="tabular text-right">{fmtRate(x.max7)}</TableCell>
                <TableCell className="tabular text-right">{fmtAge(x.age_minutes)}</TableCell>
                <TableCell><Badge variant={x.freshness === "fresh" ? "success" : "warning"}>{FRESHNESS_LABEL[x.freshness]}</Badge></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {s.usd_gap && (
          <p className="border-t px-4 py-3 text-sm text-muted-foreground">
            Brecha entre referencias en dólares: <strong>{fmtPct(s.usd_gap.gap_percent)}</strong> ({s.usd_gap.min_source} {fmtRate(s.usd_gap.min_value)} frente a {s.usd_gap.max_source} {fmtRate(s.usd_gap.max_value)}).
          </p>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Actividad del {fmtDate(s.activity.date)}</CardTitle>
            <CardDescription>Órdenes creadas {s.activity.orders_created} · pagos enviados {s.activity.payouts_sent} · abiertas ahora {s.activity.open_orders}</CardDescription></CardHeader>
          <CardContent>
            {s.activity.by_currency.length === 0 ? <p className="text-sm text-muted-foreground">Sin pagos enviados ese día.</p> : (
              <Table>
                <TableHeader><TableRow><TableHead>Moneda</TableHead><TableHead className="text-right">Volumen</TableHead><TableHead className="text-right">Comisiones</TableHead><TableHead className="text-right">Margen</TableHead></TableRow></TableHeader>
                <TableBody>{s.activity.by_currency.map((b) => (
                  <TableRow key={b.currency}><TableCell>{b.currency}</TableCell><TableCell className="tabular text-right">{fmtAmount(b.send_volume)}</TableCell><TableCell className="tabular text-right">{fmtAmount(b.fees)}</TableCell><TableCell className="tabular text-right">{fmtAmount(b.fx_margin)}</TableCell></TableRow>
                ))}</TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Liquidez VES</CardTitle><CardDescription>{s.liquidity_ves.accounts} cuenta(s) activa(s)</CardDescription></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p>Disponible: <strong className="tabular">{fmtAmount(s.liquidity_ves.available)} Bs.</strong></p>
            <p>Reservado para operaciones en curso: <span className="tabular">{fmtAmount(s.liquidity_ves.reserved)} Bs.</span></p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
