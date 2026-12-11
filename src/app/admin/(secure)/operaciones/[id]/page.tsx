import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { OrderTimeline } from "@/components/orders/timeline";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { formatMoney, formatRate, type CurrencyCode } from "@/lib/money";
import { MOVEMENT_LABELS } from "@/modules/treasury/labels";
import { formatMadrid, serverNowMs, toMadridLocalInput } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { RISK_RULES, RISK_SEVERITY, RISK_STATUS } from "@/modules/risk/labels";
import { describeSnapshot, type BeneficiarySnapshot, type PaymentInstructions } from "@/modules/orders/display";
import { nextStatuses, statusBadge, statusPermission, type OrderStatus } from "@/modules/orders/status";
import { TransitionPanel } from "./transition-panel";
import { PayoutForm } from "./payout-form";
import { RevealPayoutDetails } from "./reveal-details";

export const metadata = { title: "Operación" };

const RESERVATION_LABEL: Record<string, string> = { active: "Reservado", consumed: "Pagado", released: "Liberado" };
const PROOF_LABEL = { uploaded: "Pendiente", accepted: "Aceptado", rejected: "Rechazado" } as const;

export default async function AdminOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const access = await requireStaff("orders.read");
  const supabase = await createClient();
  const [{ data: o }, { data: history }, { data: proofs }, { data: payouts }] = await Promise.all([
    supabase.from("remittance_orders").select("*").eq("id", id).maybeSingle(),
    supabase.from("order_status_history").select("id, from_status, to_status, reason, changed_by, created_at").eq("order_id", id).order("created_at").order("id"),
    supabase.from("payment_proofs").select("id, storage_path, original_filename, size_bytes, sha256, status, review_notes, created_at").eq("order_id", id).order("created_at"),
    supabase.from("payout_proofs").select("id, storage_path, original_filename, bank_reference, paid_at, uploaded_by, created_at").eq("order_id", id),
  ]);
  if (!o) notFound();

  const actorIds = [...new Set([o.user_id, ...(history ?? []).map((h) => h.changed_by)].filter(Boolean))] as string[];
  const [{ data: actors }, { data: profile }] = await Promise.all([
    supabase.from("users").select("id, email, account_type").in("id", actorIds),
    supabase.from("user_profiles").select("first_name, last_name").eq("user_id", o.user_id).maybeSingle(),
  ]);
  const actorName = (uid: string | null) => {
    if (!uid) return "Sistema";
    const a = actors?.find((x) => x.id === uid);
    if (!a) return "—";
    return a.account_type === "client" ? `Cliente (${a.email})` : a.email;
  };
  const client = actors?.find((x) => x.id === o.user_id);
  const [{ data: movements }, { data: reservation }, { data: profit }, { data: incidents }, { data: risks }] = await Promise.all([
    can(access, "treasury.read")
      ? supabase.from("treasury_movements").select("id, kind, direction, amount, currency, occurred_at").eq("order_id", o.id).order("occurred_at")
      : Promise.resolve({ data: null }),
    can(access, "treasury.read")
      ? supabase.from("liquidity_reservations").select("status, amount, bank_account_id").eq("order_id", o.id).order("created_at", { ascending: false }).limit(1).maybeSingle()
      : Promise.resolve({ data: null }),
    can(access, "ledger.read")
      ? supabase.from("order_profitability").select("fee_amount, fx_margin_amount, bank_costs, net_profit").eq("order_id", o.id).maybeSingle()
      : Promise.resolve({ data: null }),
    can(access, "incidents.read")
      ? supabase.from("incidents").select("id, reference, title, status").eq("order_id", o.id)
      : Promise.resolve({ data: null }),
    can(access, "risk.read")
      ? supabase.from("risk_alerts").select("id, reference, rule, severity, status, summary").or(`order_id.eq.${o.id},and(order_id.is.null,user_id.eq.${o.user_id})`).order("created_at")
      : Promise.resolve({ data: null }),
  ]);
  const riskHold = (risks ?? []).find((r) => r.severity === "high" && r.status !== "dismissed");

  const status = o.status as OrderStatus;
  const badge = statusBadge(status);
  const cur = o.source_currency as "EUR" | "USD";
  const ben = describeSnapshot(o.beneficiary_snapshot as BeneficiarySnapshot);
  const pi = o.payment_instructions as PaymentInstructions;
  const targets = nextStatuses(status).filter((t) => t !== "payout_sent" && can(access, statusPermission(t)));
  const canPay = can(access, "orders.approve_payout");
  const payoutReady = ["pending_payout", "under_review"].includes(status) && o.payout_approved_at !== null;
  const showDetails = canPay && ["pending_payout", "under_review", "payout_sent"].includes(status) && o.payout_approved_at !== null;

  return (
    <>
      <Link href="/admin/operaciones" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Operaciones</Link>
      <PageHeader
        title={`Operación ${o.reference}`}
        description={`Creada ${formatMadrid(o.created_at)} · versión ${o.row_version}`}
        actions={<Badge variant={badge.variant} data-testid="admin-order-status">{badge.label}</Badge>}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle className="text-base">Acciones</CardTitle><CardDescription>Cada cambio queda en el historial con tu usuario y el motivo.</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <TransitionPanel key={o.row_version} orderId={o.id} version={o.row_version} targets={targets} />
            </CardContent>
          </Card>

          {payoutReady && canPay && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Pago en Venezuela</CardTitle>
                <CardDescription>Ejecuta la transferencia de {formatMoney(o.receive_amount_ves, "VES")} desde la banca y registra el justificante.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <RevealPayoutDetails orderId={o.id} />
                <PayoutForm key={o.row_version} orderId={o.id} version={o.row_version} defaultPaidAt={toMadridLocalInput(new Date(serverNowMs()))} />
              </CardContent>
            </Card>
          )}
          {!payoutReady && showDetails && (
            <Card>
              <CardHeader><CardTitle className="text-base">Datos de pago del beneficiario</CardTitle></CardHeader>
              <CardContent><RevealPayoutDetails orderId={o.id} /></CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle className="text-base">Comprobantes del cliente</CardTitle></CardHeader>
            <CardContent>
              {(proofs ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin comprobantes.</p>
              ) : (
                <ul className="divide-y rounded-lg border text-sm" data-testid="admin-proofs">
                  {proofs!.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                      <a href={`/api/orders/file?bucket=payment-proofs&path=${encodeURIComponent(p.storage_path)}`} target="_blank" rel="noopener" className="inline-flex items-center gap-2 hover:underline">
                        <FileText className="size-4" />{p.original_filename}
                      </a>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="font-mono" title={p.sha256}>{p.sha256.slice(0, 10)}…</span>
                        {formatMadrid(p.created_at)}
                        <Badge variant={p.status === "accepted" ? "success" : p.status === "rejected" ? "destructive" : "secondary"}>{PROOF_LABEL[p.status as keyof typeof PROOF_LABEL]}</Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {(payouts ?? []).length > 0 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Justificante del pago en Venezuela</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                {payouts!.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>Ref. <span className="font-mono">{p.bank_reference}</span> · pagado {formatMadrid(p.paid_at)} · {actorName(p.uploaded_by)}</span>
                    <a href={`/api/orders/file?bucket=payout-proofs&path=${encodeURIComponent(p.storage_path)}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-navy-800 hover:underline">
                      <FileText className="size-4" />{p.original_filename}
                    </a>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle className="text-base">Historial (inmutable)</CardTitle></CardHeader>
            <CardContent>
              <OrderTimeline history={history ?? []} />
              <ul className="mt-4 space-y-1 border-t pt-3 text-xs text-muted-foreground">
                {(history ?? []).map((h) => (
                  <li key={h.id}>{formatMadrid(h.created_at, { dateStyle: "short", timeStyle: "medium" })} · {h.from_status ?? "—"} → {h.to_status} · {actorName(h.changed_by)}</li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Importes (congelados)</CardTitle></CardHeader>
            <CardContent>
              <dl className="space-y-1.5 text-sm">
                <Row k="Envía" v={formatMoney(o.send_amount, cur)} />
                <Row k="Comisión" v={formatMoney(o.fee_amount, cur)} />
                <Row k="Neto" v={formatMoney(o.net_amount, cur)} />
                <Row k="Tasa" v={formatRate(o.rate_applied)} />
                <Row k="Recibe" v={formatMoney(o.receive_amount_ves, "VES")} />
              </dl>
            </CardContent>
          </Card>
          {(movements || profit) && (
            <Card data-testid="order-finance">
              <CardHeader><CardTitle className="text-base">Tesorería y resultado</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                {reservation && (
                  <p>Reserva VES: <span className="tabular">{formatMoney(reservation.amount, "VES")}</span> · <Badge variant={reservation.status === "active" ? "warning" : reservation.status === "consumed" ? "success" : "muted"}>{RESERVATION_LABEL[reservation.status] ?? reservation.status}</Badge></p>
                )}
                {(movements ?? []).map((m) => (
                  <p key={m.id} className="flex justify-between gap-2 text-xs">
                    <span>{MOVEMENT_LABELS[m.kind] ?? m.kind}</span>
                    <span className="tabular">{m.direction === "in" ? "+" : "−"}{formatMoney(m.amount, m.currency as CurrencyCode)}</span>
                  </p>
                ))}
                {(movements ?? []).length === 0 && !reservation && <p className="text-xs text-muted-foreground">Sin movimientos todavía (se generan al confirmar fondos).</p>}
                {profit && (
                  <dl className="space-y-1 border-t pt-2">
                    <Row k="Comisión" v={formatMoney(profit.fee_amount, cur)} />
                    <Row k="Margen cambiario" v={formatMoney(profit.fx_margin_amount, cur)} />
                    <Row k="Gastos bancarios" v={formatMoney(profit.bank_costs, cur)} />
                    <Row k="Beneficio" v={formatMoney(profit.net_profit, cur)} />
                  </dl>
                )}
              </CardContent>
            </Card>
          )}
          {risks && risks.length > 0 && (
            <Card data-testid="order-risk" className={riskHold ? "border-destructive/50" : ""}>
              <CardHeader><CardTitle className="text-base">Alertas de riesgo</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-sm">
                {riskHold && <p className="font-medium text-destructive">Pago bloqueado hasta revisar la alerta {riskHold.reference}.</p>}
                {risks.map((r) => (
                  <p key={r.id}>
                    <Badge variant={RISK_SEVERITY[r.severity as keyof typeof RISK_SEVERITY].variant} className="mr-1">{RISK_SEVERITY[r.severity as keyof typeof RISK_SEVERITY].label}</Badge>
                    {RISK_RULES[r.rule]?.label ?? r.rule} <span className="text-xs text-muted-foreground">({RISK_STATUS[r.status as keyof typeof RISK_STATUS].label})</span>
                  </p>
                ))}
                <Link href="/admin/riesgo" className="text-navy-800 hover:underline">Revisar alertas</Link>
              </CardContent>
            </Card>
          )}
          {incidents && (
            <Card>
              <CardHeader><CardTitle className="text-base">Incidencias</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-sm">
                {incidents.map((i) => (
                  <p key={i.id}><Link href={`/admin/incidencias/${i.id}`} className="hover:underline">{i.title}</Link> <span className="text-xs text-muted-foreground">({i.status})</span></p>
                ))}
                {can(access, "incidents.manage") && <Link href={`/admin/incidencias?orden=${o.reference}`} className="text-navy-800 hover:underline">Abrir incidencia</Link>}
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader><CardTitle className="text-base">Cliente</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="font-medium">{profile ? `${profile.first_name} ${profile.last_name}` : "—"}</p>
              <p className="text-muted-foreground">{client?.email ?? "—"}</p>
              {can(access, "clients.read") && <Link href={`/admin/clientes/${o.user_id}`} className="text-navy-800 hover:underline">Ver ficha</Link>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Beneficiario</CardTitle><CardDescription>Datos congelados (cuenta v{(o.beneficiary_snapshot as BeneficiarySnapshot).account_version})</CardDescription></CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="font-medium">{ben.name}</p>
              <p className="text-muted-foreground">{ben.document}</p>
              <p className="text-muted-foreground">{ben.account}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Cobro al cliente</CardTitle></CardHeader>
            <CardContent>
              <dl className="space-y-1.5 text-sm">
                <Row k="Cuenta" v={pi.bank} />
                <Row k="Importe" v={formatMoney(pi.amount, pi.currency)} />
                <Row k="Concepto" v={pi.concept} />
                <Row k="Plazo" v={formatMadrid(o.payment_due_at)} />
                {o.funds_confirmed_at && <Row k="Fondos confirmados" v={formatMadrid(o.funds_confirmed_at)} />}
                {o.payout_approved_at && <Row k="Pago aprobado" v={formatMadrid(o.payout_approved_at)} />}
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="text-right font-medium tabular">{v}</dd>
    </div>
  );
}
