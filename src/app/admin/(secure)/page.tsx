import {
  AlertTriangle, ArrowDownToLine, Database, CheckCircle2, Clock, Coins, ExternalLink, Eye, Hourglass, Landmark, Lock, Percent, Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActivityChart } from "@/components/admin/activity-chart";
import { KpiCard } from "@/components/admin/kpi-card";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoney, formatRate } from "@/lib/money";
import { requireStaff } from "@/modules/access/guards";
import { getDashboardMetrics, type Bucket } from "@/modules/dashboard/metrics";
import { IncomeChart } from "@/components/admin/income-chart";
import Link from "next/link";
import { isDemo } from "@/lib/env";

export const metadata = { title: "Dashboard" };

export default async function AdminDashboard({ searchParams }: PageProps<"/admin">) {
  const access = await requireStaff();
  const { denied, vista } = await searchParams;
  const bucket: Bucket = vista === "semana" ? "week" : vista === "mes" ? "month" : "day";
  const canDashboard = access.permissions.includes("dashboard.read");
  const m = canDashboard ? await getDashboardMetrics(bucket) : null;
  const VIEWS = [["dia", "day", "Días (30)"], ["semana", "week", "Semanas (12)"], ["mes", "month", "Meses (12)"]] as const;

  return (
    <>
      <PageHeader
        title="Panel general"
        description="Visión del día en tiempo real (Europe/Madrid)."
        actions={
          <div className="flex flex-wrap gap-2" data-testid="client-view-shortcuts">
            <Button asChild variant="outline"><a href="/" target="_blank" rel="noopener noreferrer"><ExternalLink />Web pública</a></Button>
            {access.permissions.includes("clients.read") && (
              <Button asChild variant="secondary"><Link href="/admin/vista-cliente"><Eye />Ver como cliente</Link></Button>
            )}
            {isDemo && access.roles.includes("super_admin") && (
              <Button asChild variant="outline"><Link href="/admin/demo"><Database />Datos de demo</Link></Button>
            )}
          </div>
        }
      />
      {denied && (
        <Alert variant="destructive" className="mb-6">
          <AlertTriangle />
          <AlertTitle>Acceso denegado</AlertTitle>
          <AlertDescription>Tu rol no tiene permiso para ese módulo.</AlertDescription>
        </Alert>
      )}
      {!m ? (
        <p className="text-sm text-muted-foreground">Tu rol no incluye el panel general.</p>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Operaciones hoy" value={String(m.todayCount)} icon={Clock} />
            <KpiCard label="Necesitan intervención" value={String(m.pendingCount)} icon={Hourglass} tone={m.pendingCount ? "warning" : "default"} />
            <KpiCard label="Pendientes de pagar al beneficiario" value={String(m.toPayCount)} icon={ArrowDownToLine} />
            <KpiCard label="Completadas hoy" value={String(m.completedCount)} icon={CheckCircle2} tone="success" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Volumen EUR hoy" value={formatMoney(m.volume.EUR, "EUR")} icon={Coins} />
            <KpiCard label="Volumen USD · CAD hoy" value={`${formatMoney(m.volume.USD, "USD")} · ${formatMoney(m.volume.CAD, "CAD")}`} icon={Coins} />
            <KpiCard label="A pagar hoy (VES · USDT)" value={`${formatMoney(m.volume.VES, "VES")} · ${formatMoney(m.volume.USDT, "USDT")}`} icon={Coins} />
            <KpiCard
              label="Pendiente de confirmar"
              value={`${formatMoney(m.pendingToConfirm.EUR, "EUR")} · ${formatMoney(m.pendingToConfirm.USD, "USD")} · ${formatMoney(m.pendingToConfirm.CAD, "CAD")}`}
              icon={Wallet}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Liquidez disponible (VES · USDT)" value={`${formatMoney(m.vesAvailable, "VES")} · ${formatMoney(m.usdtAvailable, "USDT")}`} icon={Landmark} tone="success" />
            <KpiCard label="Comprometido en reservas" value={`${formatMoney(m.vesReserved, "VES")} · ${formatMoney(m.usdtReserved, "USDT")}`} icon={Lock} />
            <KpiCard
              label="Comisión + margen (acumulado)"
              value={`${formatMoney(Number(m.feeIncome.EUR) + Number(m.fxMargin.EUR), "EUR")} · ${formatMoney(Number(m.feeIncome.USD) + Number(m.fxMargin.USD), "USD")} · ${formatMoney(Number(m.feeIncome.CAD) + Number(m.fxMargin.CAD), "CAD")}`}
              icon={Percent}
              hint="Detalle por operación en Contabilidad."
            />
            <KpiCard label="Incidencias abiertas" value={String(m.openIncidents)} icon={AlertTriangle} tone={m.openIncidents ? "danger" : "default"} />
          </div>

          <div className="flex flex-wrap items-center gap-2" data-testid="dashboard-views">
            {VIEWS.map(([slug, b, label]) => (
              <Link
                key={slug}
                href={`/admin?vista=${slug}`}
                className={`rounded-full border px-3 py-1 text-sm ${bucket === b ? "border-navy-900 bg-navy-900 text-white" : "bg-white hover:border-navy-300"}`}
              >
                {label}
              </Link>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Ingresos EUR por periodo</CardTitle>
                <CardDescription>Comisión y margen cambiario reconocidos al pagar en Venezuela.</CardDescription>
              </CardHeader>
              <CardContent><IncomeChart data={m.series.map((p) => ({ day: p.day, ...p.EUR }))} currency="EUR" /></CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Ingresos USD por periodo</CardTitle>
                <CardDescription>Mismo criterio de reconocimiento.</CardDescription>
              </CardHeader>
              <CardContent><IncomeChart data={m.series.map((p) => ({ day: p.day, ...p.USD }))} currency="USD" /></CardContent>
            </Card>
          </div>
          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Operaciones creadas por periodo</CardTitle>
                <CardDescription>Excluye canceladas, vencidas y reembolsadas.</CardDescription>
              </CardHeader>
              <CardContent><ActivityChart data={m.series} /></CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Tasa comercial activa</CardTitle>
                <CardDescription>Solo un administrador financiero puede activarla.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {([["EUR", "VES"], ["USD", "VES"], ["CAD", "VES"], ["EUR", "USDT"], ["USD", "USDT"], ["CAD", "USDT"]] as const).map(([c, pay]) => {
                  const r = m.activeRates.find((x) => x.currency === c && x.payout === pay);
                  return (
                    <div key={`${c}-${pay}`} className="flex items-center justify-between rounded-lg border px-3 py-2.5">
                      <span className="text-sm font-medium">{c} → {pay}</span>
                      {r ? (
                        <span className="tabular text-sm font-semibold">{formatRate(r.rate)}</span>
                      ) : (
                        <span className="text-xs text-warning">Sin tasa activa</span>
                      )}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
