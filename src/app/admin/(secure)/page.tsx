import {
  AlertTriangle, ArrowDownToLine, CheckCircle2, Clock, Coins, Hourglass, Landmark, Lock, Percent, Wallet,
} from "lucide-react";
import { ActivityChart } from "@/components/admin/activity-chart";
import { KpiCard } from "@/components/admin/kpi-card";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoney, formatRate } from "@/lib/money";
import { requireStaff } from "@/modules/access/guards";
import { getDashboardMetrics } from "@/modules/dashboard/metrics";

export const metadata = { title: "Dashboard" };

export default async function AdminDashboard({ searchParams }: PageProps<"/admin">) {
  const access = await requireStaff();
  const { denied } = await searchParams;
  const canDashboard = access.permissions.includes("dashboard.read");
  const m = canDashboard ? await getDashboardMetrics() : null;

  return (
    <>
      <PageHeader title="Panel general" description="Visión del día en tiempo real (Europe/Madrid)." />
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
            <KpiCard label="Pendientes de pagar en VE" value={String(m.toPayCount)} icon={ArrowDownToLine} />
            <KpiCard label="Completadas hoy" value={String(m.completedCount)} icon={CheckCircle2} tone="success" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Volumen EUR hoy" value={formatMoney(m.volume.EUR, "EUR")} icon={Coins} />
            <KpiCard label="Volumen USD hoy" value={formatMoney(m.volume.USD, "USD")} icon={Coins} />
            <KpiCard label="Equivalente VES hoy" value={formatMoney(m.volume.VES, "VES")} icon={Coins} />
            <KpiCard
              label="Pendiente de confirmar"
              value={`${formatMoney(m.pendingToConfirm.EUR, "EUR")} · ${formatMoney(m.pendingToConfirm.USD, "USD")}`}
              icon={Wallet}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Liquidez VES disponible" value={formatMoney(m.vesAvailable, "VES")} icon={Landmark} tone="success" />
            <KpiCard label="VES comprometidos (reservas)" value={formatMoney(m.vesReserved, "VES")} icon={Lock} />
            <KpiCard
              label="Ingresos por comisión"
              value={`${formatMoney(m.feeIncome.EUR, "EUR")} · ${formatMoney(m.feeIncome.USD, "USD")}`}
              icon={Percent}
              hint="Margen y beneficio neto detallados en Contabilidad (Fase 4)."
            />
            <KpiCard label="Incidencias abiertas" value={String(m.openIncidents)} icon={AlertTriangle} tone={m.openIncidents ? "danger" : "default"} />
          </div>

          <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Operaciones · últimos 30 días</CardTitle>
                <CardDescription>Vistas semanal y mensual de volumen en la Fase 4.</CardDescription>
              </CardHeader>
              <CardContent><ActivityChart data={m.series} /></CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Tasa comercial activa</CardTitle>
                <CardDescription>Solo un administrador financiero puede activarla.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {(["EUR", "USD"] as const).map((c) => {
                  const r = m.activeRates.find((x) => x.currency === c);
                  return (
                    <div key={c} className="flex items-center justify-between rounded-lg border px-3 py-2.5">
                      <span className="text-sm font-medium">{c} → VES</span>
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
