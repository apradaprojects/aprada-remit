import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { computeQuote, formatMoney, formatRate } from "@/lib/money";
import { formatMadrid, toMadridLocalInput, serverNowMs } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { FeeForm, RateDecision, RateForm, type FeeOption } from "./forms";

export const metadata = { title: "Tasas APRADA" };

const PAIRS = [["EUR", "VES"], ["USD", "VES"], ["CAD", "VES"], ["EUR", "USDT"], ["USD", "USDT"], ["CAD", "USDT"]] as const;

const STATUS = {
  draft: { label: "Borrador", variant: "muted" },
  scheduled: { label: "Programada", variant: "warning" },
  active: { label: "Activa", variant: "success" },
  inactive: { label: "Desactivada", variant: "destructive" },
  superseded: { label: "Sustituida", variant: "outline" },
} as const;

type FeeRow = { id: string; name: string; source_currency: "EUR" | "USD" | "CAD"; payout_currency: "VES" | "USDT"; fixed_amount: string; percent: string; min_fee: string; max_fee: string | null; min_send_amount: string; max_send_amount: string; is_active: boolean; created_at: string };

export default async function RatesPage() {
  const access = await requireStaff("rates.read");
  const supabase = await createClient();
  const [{ data: rates }, { data: fees }, { data: sources }] = await Promise.all([
    supabase
      .from("commercial_rates")
      .select("id, source_currency, payout_currency, rate, reference_rate, margin_percent, status, scheduled_for, activated_at, activated_by, deactivated_at, deactivation_reason, deviation_acknowledged, notes, created_at, created_by, fee_id, exchange_sources(name)")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("fees").select("id, name, source_currency, payout_currency, fixed_amount, percent, min_fee, max_fee, min_send_amount, max_send_amount, is_active, created_at").order("created_at", { ascending: false }),
    supabase.from("exchange_sources").select("code, name, base_currency").order("display_order"),
  ]);
  const feeList = (fees ?? []) as FeeRow[];
  const feeById = new Map(feeList.map((f) => [f.id, f]));
  const toSchedule = (f: FeeRow) => ({ fixedAmount: f.fixed_amount, percent: f.percent, minFee: f.min_fee, maxFee: f.max_fee, minSendAmount: f.min_send_amount, maxSendAmount: f.max_send_amount });
  const feeOptions: FeeOption[] = feeList.map((f) => ({ id: f.id, name: f.name, currency: f.source_currency, payout: f.payout_currency, ...toSchedule(f) }));

  const people = new Set((rates ?? []).flatMap((r) => [r.created_by, r.activated_by]).filter(Boolean) as string[]);
  const { data: users } = people.size ? await supabase.from("users").select("id, email").in("id", [...people]) : { data: [] };
  const email = new Map((users ?? []).map((u) => [u.id, u.email]));

  const canManage = can(access, "rates.manage");
  const canActivate = can(access, "rates.activate");
  const defaultAt = toMadridLocalInput(new Date(serverNowMs() + 60 * 60_000));

  return (
    <>
      <PageHeader title="Tasas comerciales APRADA" description="Separadas de los indicadores de FX CONTROL. Nunca se activan automáticamente sin autorización." />

      <div className="mb-6 grid gap-4 md:grid-cols-2">
        {PAIRS.map(([cur, pay]) => {
          const active = (rates ?? []).find((r) => r.source_currency === cur && r.payout_currency === pay && r.status === "active");
          const fee = active ? feeById.get(active.fee_id) : undefined;
          return (
            <Card key={`${cur}-${pay}`} data-testid={pay === "VES" ? `active-rate-${cur}` : `active-rate-${cur}-${pay}`}>
              <CardHeader>
                <CardDescription>Tasa activa {cur} → {pay}</CardDescription>
                <CardTitle className="text-3xl tabular">{active ? formatRate(active.rate) : "Sin tasa activa"}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {active && fee ? (
                  <>
                    <p className="text-muted-foreground">
                      Desde {formatMadrid(active.activated_at)} · por {email.get(active.activated_by ?? "") ?? "—"} · margen {Number(active.margin_percent).toFixed(2)} % · comisión «{fee.name}»
                    </p>
                    <ul className="grid grid-cols-3 gap-2 tabular">
                      {["100", "500", "1000"].map((amt) => {
                        let text = "Fuera de límites";
                        try {
                          text = formatMoney(computeQuote(amt, active.rate, toSchedule(fee)).receiveAmount, pay);
                        } catch {}
                        return (
                          <li key={amt} className="rounded-md bg-navy-50 px-2 py-1.5">
                            <span className="block text-xs text-muted-foreground">{formatMoney(amt, cur)}</span>
                            <span className="font-medium">{text}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                ) : (
                  <p className="text-muted-foreground">Los clientes no pueden cotizar en {cur} → {pay} hasta que se active una tasa.</p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="mb-6 grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Nueva tasa</CardTitle>
            <CardDescription>Se crea en borrador. Activación inmediata o programada en el historial.</CardDescription>
          </CardHeader>
          <CardContent>
            <RateForm fees={feeOptions} sources={(sources ?? []).map((s) => ({ code: s.code, name: s.name, base: s.base_currency }))} canCreate={canManage} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Nueva comisión</CardTitle>
            <CardDescription>Fijo + porcentaje con mínimo y máximo, y límites de envío. Inmutable una vez creada.</CardDescription>
          </CardHeader>
          <CardContent>{canManage ? <FeeForm /> : <p className="text-sm text-muted-foreground">Tu rol no permite crear comisiones.</p>}</CardContent>
        </Card>
      </div>

      <Card className="mb-6">
        <CardHeader><CardTitle>Historial de tasas</CardTitle></CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Estado</TableHead>
                <TableHead>Moneda</TableHead>
                <TableHead className="text-right">Tasa</TableHead>
                <TableHead className="text-right">Referencia</TableHead>
                <TableHead className="text-right">Margen</TableHead>
                <TableHead>Comisión</TableHead>
                <TableHead>Creada</TableHead>
                <TableHead>Vigencia</TableHead>
                <TableHead className="pr-6 text-right">Acciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(rates ?? []).length === 0 && (
                <TableRow><TableCell colSpan={9} className="py-8 text-center text-muted-foreground">Aún no hay tasas.</TableCell></TableRow>
              )}
              {(rates ?? []).map((r) => {
                const st = STATUS[r.status as keyof typeof STATUS];
                const src = r.exchange_sources as unknown as { name: string } | null;
                return (
                  <TableRow key={r.id} data-testid={`rate-row-${r.status}`} data-rate-id={r.id}>
                    <TableCell className="pl-6"><Badge variant={st.variant}>{st.label}</Badge>{r.deviation_acknowledged && <Badge variant="warning" className="ml-1">Desviación confirmada</Badge>}</TableCell>
                    <TableCell>{r.source_currency} → {r.payout_currency}</TableCell>
                    <TableCell className="text-right font-medium tabular">{formatRate(r.rate)}</TableCell>
                    <TableCell className="text-right tabular">{r.reference_rate ? `${formatRate(r.reference_rate)}${src ? ` · ${src.name}` : ""}` : "—"}</TableCell>
                    <TableCell className="text-right tabular">{Number(r.margin_percent).toFixed(2)} %</TableCell>
                    <TableCell>{feeById.get(r.fee_id)?.name ?? "—"}</TableCell>
                    <TableCell className="text-xs">{formatMadrid(r.created_at)}<br /><span className="text-muted-foreground">{email.get(r.created_by ?? "") ?? ""}</span></TableCell>
                    <TableCell className="text-xs">
                      {r.status === "scheduled" && <>Programada: {formatMadrid(r.scheduled_for)}</>}
                      {r.activated_at && <>Activa: {formatMadrid(r.activated_at)}<br /></>}
                      {r.deactivated_at && <>Fin: {formatMadrid(r.deactivated_at)}</>}
                      {r.deactivation_reason && <span className="block text-muted-foreground">{r.deactivation_reason}</span>}
                    </TableCell>
                    <TableCell className="pr-6 text-right">
                      {canActivate && ["draft", "scheduled", "active"].includes(r.status) ? (
                        <RateDecision rateId={r.id} status={r.status} defaultAt={defaultAt} />
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Comisiones</CardTitle><CardDescription>La comisión vigente de cada par (envío → cobro) es la de su tasa activa.</CardDescription></CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Nombre</TableHead><TableHead>Moneda</TableHead><TableHead className="text-right">Fijo</TableHead>
                <TableHead className="text-right">%</TableHead><TableHead className="text-right">Mín / Máx</TableHead><TableHead className="text-right">Envío mín / máx</TableHead><TableHead className="pr-6">Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {feeList.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="pl-6 font-medium">{f.name}</TableCell>
                  <TableCell>{f.source_currency} → {f.payout_currency}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(f.fixed_amount, f.source_currency)}</TableCell>
                  <TableCell className="text-right tabular">{Number(f.percent)} %</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(f.min_fee, f.source_currency)} / {f.max_fee ? formatMoney(f.max_fee, f.source_currency) : "—"}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(f.min_send_amount, f.source_currency)} / {formatMoney(f.max_send_amount, f.source_currency)}</TableCell>
                  <TableCell className="pr-6">{f.is_active ? <Badge variant="success">Vigente</Badge> : <Badge variant="muted">Disponible</Badge>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
