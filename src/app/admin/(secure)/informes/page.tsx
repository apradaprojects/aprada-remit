import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid, serverNowMs } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { emailProvider } from "@/modules/reports/email";
import { fmtDate, fmtRate } from "@/modules/reports/summary";
import { GenerateForm, ProposalForm, RecipientsForm } from "./forms";
import { REPORT_STATUS } from "./labels";

export const metadata = { title: "Informe diario" };

export default async function ReportsPage() {
  const access = await requireStaff("reports.read");
  const supabase = await createClient();
  const [{ data: reports }, { data: settings }, { data: sources }] = await Promise.all([
    supabase.from("daily_fx_reports").select("id, report_date, status, generated_at, proposed_rate_eur, proposed_rate_usd, emailed_at, emailed_to, error, pdf_storage_path")
      .order("report_date", { ascending: false }).limit(60),
    supabase.from("platform_settings").select("key, value").in("key", ["report_recipients", "rate_proposal", "report_schedule"]),
    supabase.from("exchange_sources").select("code, name, base_currency, quote_currency").eq("quote_currency", "VES").eq("is_enabled", true).order("display_order"),
  ]);
  const setting = (k: string) => settings?.find((s) => s.key === k)?.value;
  const recipients = (setting("report_recipients") as string[]) ?? [];
  const proposal = (setting("rate_proposal") as Record<string, { source: string; margin_percent: number }>) ?? {};
  const today = new Date(serverNowMs()).toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" });
  const provider = emailProvider();

  return (
    <>
      <PageHeader
        title="Informe diario de divisas"
        description="Se genera solo cada día a las 08:00 (hora de Madrid) con PDF. Propone tasas, nunca las activa."
        actions={can(access, "reports.manage") ? <GenerateForm date={today} label="Generar informe de hoy" redirect /> : undefined}
      />
      {!provider && (
        <Alert variant="warning" className="mb-6">
          <AlertDescription>
            No hay proveedor de correo configurado: los informes se generan y guardan, pero el envío queda pendiente. Para
            activarlo hace falta una clave de Brevo (BREVO_API_KEY) y un remitente verificado (REPORT_EMAIL_FROM) en el servidor.
          </AlertDescription>
        </Alert>
      )}
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Envío</CardTitle>
            <CardDescription>Proveedor: {provider === "brevo" ? "Brevo" : provider === "mailpit" ? "Mailpit (solo desarrollo local)" : "ninguno"}.</CardDescription></CardHeader>
          <CardContent>
            {can(access, "reports.manage") ? <RecipientsForm current={recipients} /> : <p className="text-sm">{recipients.join(", ") || "Sin destinatarios."}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Tasa propuesta</CardTitle>
            <CardDescription>Referencia × (1 − margen). Si la referencia está desactualizada, no se propone tasa.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            {(["EUR", "USD", "CAD"] as const).map((c) => {
              const list = (sources ?? []).filter((s) => s.base_currency === c || (c === "USD" && s.base_currency === "USDT"));
              return can(access, "rates.manage") ? (
                <ProposalForm key={c} currency={c} source={proposal[c]?.source ?? ""} margin={proposal[c]?.margin_percent ?? 3} sources={list} />
              ) : (
                <p key={c} className="text-sm">{c}: {list.find((s) => s.code === proposal[c]?.source)?.name ?? "—"} · margen {proposal[c]?.margin_percent ?? "—"} %</p>
              );
            })}
          </CardContent>
        </Card>
      </div>
      <Card className="py-0">
        <Table data-testid="reports-table">
          <TableHeader>
            <TableRow><TableHead>Fecha</TableHead><TableHead>Estado</TableHead><TableHead className="text-right">Propuesta EUR</TableHead><TableHead className="text-right">Propuesta USD</TableHead><TableHead>Generado</TableHead><TableHead>Correo</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {(reports ?? []).map((r) => {
              const st = REPORT_STATUS[r.status as keyof typeof REPORT_STATUS];
              return (
                <TableRow key={r.id}>
                  <TableCell><Link href={`/admin/informes/${r.report_date}`} className="font-medium text-brand-700 hover:underline">{fmtDate(r.report_date)}</Link></TableCell>
                  <TableCell><Badge variant={st.variant}>{st.label}</Badge></TableCell>
                  <TableCell className="tabular text-right">{fmtRate(r.proposed_rate_eur)}</TableCell>
                  <TableCell className="tabular text-right">{fmtRate(r.proposed_rate_usd)}</TableCell>
                  <TableCell className="text-muted-foreground">{formatMadrid(r.generated_at)}</TableCell>
                  <TableCell className="max-w-64 truncate text-xs text-muted-foreground" title={r.error ?? ""}>
                    {r.emailed_at ? `Enviado ${formatMadrid(r.emailed_at)}` : (r.error ?? "—")}
                  </TableCell>
                </TableRow>
              );
            })}
            {(reports ?? []).length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Aún no hay informes.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
