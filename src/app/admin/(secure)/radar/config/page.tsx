import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { DEFAULT_THRESHOLDS } from "@/modules/radar/alerts";
import { marketLabel, type MarketRow } from "@/modules/radar/runner";
import { MarketForm, RuleForm, ThresholdsForm, type MarketOption } from "./forms";

export const metadata = { title: "Configurar Radar P2P" };

export default async function RadarConfigPage() {
  const access = await requireStaff("radar.manage");
  const supabase = await createClient();
  const [m, r, s] = await Promise.all([
    supabase.from("radar_markets").select("*").order("id"),
    supabase.from("radar_rules").select("*").order("name"),
    supabase.from("platform_settings").select("value").eq("key", "radar_alerts").maybeSingle(),
  ]);
  const markets = (m.data ?? []) as MarketRow[];
  const options: MarketOption[] = markets.filter((x) => x.is_enabled).map((x) => ({ id: x.id, label: marketLabel(x), side: x.trade_type, fiat: x.fiat }));
  const t = { ...DEFAULT_THRESHOLDS, ...(s.data?.value as object | undefined) };
  const canRules = can(access, "rates.manage");

  return (
    <>
      <PageHeader title="Configurar Radar P2P" actions={<Button asChild variant="secondary"><Link href="/admin/radar">Volver al radar</Link></Button>} />
      {canRules && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Reglas de cálculo</CardTitle>
            <CardDescription>Guardar una regla descarta su propuesta abierta. Ningún modo activa una tasa.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {(r.data ?? []).map((rule) => (
              <details key={rule.id} className="rounded-md border p-3">
                <summary className="cursor-pointer text-sm font-medium">{rule.name}{rule.is_enabled ? "" : " (desactivada)"}</summary>
                <div className="pt-3"><RuleForm key={rule.updated_at} rule={rule} markets={options} /></div>
              </details>
            ))}
            <details className="rounded-md border p-3" open={!r.data?.length}>
              <summary className="cursor-pointer text-sm font-medium">Nueva regla</summary>
              <div className="pt-3"><RuleForm key={r.data?.length ?? 0} markets={options} /></div>
            </details>
          </CardContent>
        </Card>
      )}
      <Card className="mb-6">
        <CardHeader><CardTitle>Mercados y criterios de calidad</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {markets.map((x) => (
            <details key={x.id} className="rounded-md border p-3">
              <summary className="cursor-pointer text-sm font-medium">{marketLabel(x)}{x.is_enabled ? "" : " (desactivado)"}</summary>
              <div className="pt-3"><MarketForm market={x as unknown as Record<string, string>} /></div>
            </details>
          ))}
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">Añadir mercado</summary>
            <div className="pt-3"><MarketForm key={markets.length} /></div>
          </details>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Umbrales de alerta</CardTitle></CardHeader>
        <CardContent><ThresholdsForm thresholds={{ price: t.price_change_percent, dispersion: t.dispersion_percent, gap: t.rate_gap_percent }} /></CardContent>
      </Card>
    </>
  );
}
