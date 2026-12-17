import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isDemo } from "@/lib/env";
import { createSystemClient } from "@/lib/supabase/admin";
import { requireStaff } from "@/modules/access/guards";
import { demoPlanSummary, type DemoCursor } from "@/modules/demo/runner";
import { DemoHistoryRunner } from "./runner-client";

export const metadata = { title: "Datos de demostración" };
// Cada tramo del generador dura ~20 s
export const maxDuration = 60;

export default async function DemoDataPage() {
  const access = await requireStaff("settings.manage");
  if (!isDemo || !access.roles.includes("super_admin")) notFound();
  const { data: status, error } = await createSystemClient().rpc("system_demo_status");
  const installed = !error && !!status;
  const s = (status ?? {}) as { orders?: number; demo_clients?: number; staff?: number; progress?: Partial<DemoCursor> };
  const progress = s.progress && s.progress.phase ? (s.progress as DemoCursor) : null;
  const plan = demoPlanSummary();

  return (
    <>
      <PageHeader
        title="Datos de demostración"
        description="Llena la demo con clientes, beneficiarios y dos meses de operaciones ficticias para presentarla."
      />
      {!installed ? (
        <Alert variant="warning">
          <AlertTitle>Herramientas no instaladas</AlertTitle>
          <AlertDescription>
            Ejecuta el archivo <code>supabase/demo/demo-history.sql</code> en el SQL Editor de Supabase y recarga esta página.
          </AlertDescription>
        </Alert>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <Card>
            <CardHeader>
              <CardTitle>Generar historial</CardTitle>
              <CardDescription>
                Cada operación recorre el flujo real de la app: cotización, orden, justificante, confirmación de fondos,
                reserva de liquidez, pago en Venezuela y contabilidad. Después se fecha en el pasado.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DemoHistoryRunner initial={progress} total={plan.orders} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Qué se crea</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <p><strong className="text-navy-950">{plan.clients}</strong> clientes ficticios con identidad verificada (España, Europa, EE. UU. y Canadá).</p>
              <p><strong className="text-navy-950">{plan.beneficiaries}</strong> beneficiarios en bancos venezolanos y Pago Móvil.</p>
              <p><strong className="text-navy-950">{plan.orders}</strong> operaciones en 60 días: {plan.byTarget.completed ?? 0} completadas, cancelaciones, vencidas, reembolsos y 10 abiertas hoy en cada fase.</p>
              <p>Tasas EUR, USD y CAD alineadas con el mercado P2P, una cuenta de pagos VES adicional y compras de liquidez periódicas.</p>
              <p>Alertas de riesgo de ejemplo (revisadas y abiertas) y una incidencia.</p>
              <p className="pt-2 text-xs">Situación actual: {s.orders ?? 0} operaciones, {s.demo_clients ?? 0} clientes de demo, {s.staff ?? 0} superadministradores.</p>
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
