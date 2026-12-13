import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid, serverNowMs, toMadridLocalInput } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { fmtAge, fmtPct, fmtRate } from "@/modules/reports/summary";
import { ShieldCheck } from "lucide-react";
import { ObservationForm } from "./forms";
import { KIND_LABEL, METHOD_LABEL, displayStatus, type FxOverviewRow } from "./labels";

export const metadata = { title: "FX Control" };

export default async function FxControlPage() {
  const access = await requireStaff("fx.read");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_fx_overview");
  const rows = (data ?? []) as FxOverviewRow[];
  const now = serverNowMs();
  const canManage = can(access, "fx.manage");
  const options = rows.filter((r) => r.is_enabled).map((r) => ({
    code: r.code, name: r.name, pair: `${r.base_currency}/${r.quote_currency}`, automated: r.fetch_method !== "manual",
  }));

  return (
    <>
      <PageHeader title="FX CONTROL" description="Referencias cambiarias externas, cada una con su dato y su antigüedad. Separadas de las tasas comerciales APRADA." />
      <Alert variant="info" className="mb-6">
        <ShieldCheck />
        <AlertTitle>Solo se consultan automáticamente las fuentes con API oficial verificada</AlertTitle>
        <AlertDescription>
          Hoy: BCE (EUR/USD) y Yadio (CAD). BCV, Binance, OKX, BingX y MEXC no ofrecen API pública documentada; Bybit y Bitget exigen
          una clave de anunciante; DolarParalelo no tiene API. Esas fuentes se cargan a mano
          con autor y hora. Si una fuente falla, nunca se usa el valor de otra. Los anuncios de Binance P2P se consultan aparte, en{" "}
          <Link href="/admin/radar" className="underline">Radar P2P</Link>. Datos CAD:{" "}
          <a href="https://yadio.io" target="_blank" rel="noreferrer" className="underline">yadio.io</a>.
        </AlertDescription>
      </Alert>
      {error && <Alert variant="destructive" className="mb-6"><AlertDescription>No se pudo cargar FX CONTROL.</AlertDescription></Alert>}

      <Card className="mb-6 py-0">
        <Table data-testid="fx-sources">
          <TableHeader>
            <TableRow>
              <TableHead>Fuente</TableHead>
              <TableHead>Par</TableHead>
              <TableHead>Método</TableHead>
              <TableHead className="text-right">Último valor</TableHead>
              <TableHead className="text-right">Variación</TableHead>
              <TableHead>Fecha del dato</TableHead>
              <TableHead>Estado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const st = displayStatus(r);
              const age = r.last_observed_at ? (now - new Date(r.last_observed_at).getTime()) / 60000 : null;
              return (
                <TableRow key={r.code} data-source={r.code}>
                  <TableCell>
                    <Link href={`/admin/fx/${r.code}`} className="font-medium text-brand-700 hover:underline">{r.name}</Link>
                    <div className="text-xs text-muted-foreground">{KIND_LABEL[r.kind] ?? r.kind} · fiabilidad {Math.round(Number(r.reliability_score) * 100)} %</div>
                  </TableCell>
                  <TableCell className="tabular">{r.base_currency}/{r.quote_currency}</TableCell>
                  <TableCell>{METHOD_LABEL[r.fetch_method] ?? r.fetch_method}</TableCell>
                  <TableCell className="tabular text-right font-medium">{fmtRate(r.last_value)}</TableCell>
                  <TableCell className={`tabular text-right ${r.change_percent != null && Number(r.change_percent) > 0 ? "text-emerald-700" : r.change_percent != null && Number(r.change_percent) < 0 ? "text-red-700" : ""}`}>{fmtPct(r.change_percent)}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {r.last_observed_at ? <>{formatMadrid(r.last_observed_at)} <span className="text-xs">(hace {fmtAge(age)})</span></> : "Sin datos"}
                    {r.last_error && <div className="max-w-56 truncate text-xs text-destructive" title={r.last_error}>{r.last_error}</div>}
                  </TableCell>
                  <TableCell><Badge variant={st.variant}>{st.label}</Badge></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>

      {canManage && (
        <Card>
          <CardHeader>
            <CardTitle>Registrar un dato manual</CardTitle>
            <CardDescription>
              Copia el valor publicado por la fuente con su fecha y hora. Queda registrado a tu nombre y no se puede editar: un
              error se corrige registrando el dato correcto.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ObservationForm sources={options} defaultAt={toMadridLocalInput(new Date(now))} />
          </CardContent>
        </Card>
      )}
    </>
  );
}
