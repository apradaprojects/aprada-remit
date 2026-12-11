import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Eye, ExternalLink, Send, ShieldCheck, Users } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { format, getDictionary } from "@/lib/i18n";
import { formatMoney, formatRate, type CurrencyCode } from "@/lib/money";
import { formatMadrid } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { describeAccount } from "@/modules/beneficiaries/display";
import { KYC_TONE } from "@/modules/kyc/status";
import { describeSnapshot, type BeneficiarySnapshot, type PaymentInstructions } from "@/modules/orders/display";
import { ORDER_STATUS_LABELS, statusBadge, type OrderStatus } from "@/modules/orders/status";
import { explorerTxUrl } from "@/modules/beneficiaries/wallet";

export const metadata = { title: "Vista del cliente" };

/**
 * Vista del cliente en SOLO LECTURA para revisión y atención telefónica.
 * Muestra lo que el cliente ve en su cuenta (mismos textos y estados) sin ninguna acción:
 * el personal no puede operar en su nombre. Cada apertura queda auditada con su autor.
 * Nunca se muestran datos que el cliente no ve (margen, tasa de referencia, alertas internas).
 */
export default async function ClientViewPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ op?: string }>;
}) {
  const { id } = await params;
  const { op = "" } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const access = await requireStaff("clients.read");
  const supabase = await createClient();

  // Registro de auditoría ANTES de leer nada: si no se puede auditar, no se muestra
  const { data: logged, error: logError } = await supabase.rpc("admin_log_client_view", { p_user_id: id });
  if (logError) throw new Error("No se pudo registrar la consulta en la auditoría.");
  if (!logged) notFound();

  const canOrders = can(access, "orders.read");
  const canBens = can(access, "beneficiaries.read");
  const { t } = await getDictionary();
  const [{ data: u }, { data: p }, { data: lastKyc }, { data: orders }, { data: quotes }, { data: bens }] = await Promise.all([
    supabase.from("users").select("email, kyc_status, status").eq("id", id).single(),
    supabase.from("user_profiles").select("first_name, last_name").eq("user_id", id).maybeSingle(),
    supabase.from("identity_verifications").select("status, rejection_reason, submitted_at").eq("user_id", id).order("submitted_at", { ascending: false }).limit(1).maybeSingle(),
    canOrders
      ? supabase.from("remittance_orders")
          .select("id, reference, status, source_currency, send_amount, fee_amount, rate_applied, receive_amount, payout_currency, payment_method, beneficiary_snapshot, payment_instructions, payment_due_at, created_at")
          .eq("user_id", id).order("created_at", { ascending: false }).limit(50)
      : Promise.resolve({ data: [] as never[] }),
    canOrders
      ? supabase.from("quotes").select("id, reference, source_currency, payout_currency, send_amount, receive_amount, rate_applied, status, expires_at")
          .eq("user_id", id).eq("status", "issued").gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as never[] }),
    canBens
      ? supabase.from("beneficiaries")
          .select("id, first_name, last_name, alias, is_archived, beneficiary_accounts(payout_method, bank_code, account_type, account_last4, pago_movil_phone, crypto_network, wallet_address_hint, is_current)")
          .eq("user_id", id).eq("is_archived", false)
      : Promise.resolve({ data: [] as never[] }),
  ]);
  if (!u) notFound();

  const kyc = (u.kyc_status ?? "not_started") as keyof typeof KYC_TONE;
  const selected = (orders ?? []).find((o) => o.id === op) ?? null;
  const [{ data: history }, { data: payouts }] = selected
    ? await Promise.all([
        supabase.from("order_status_history").select("id, to_status, reason, created_at").eq("order_id", selected.id).order("created_at").order("id"),
        supabase.from("payout_proofs").select("bank_reference, paid_at").eq("order_id", selected.id),
      ])
    : [{ data: [] }, { data: [] }];

  return (
    <>
      <Link href={`/admin/clientes/${id}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Ficha del cliente</Link>
      <Alert className="mb-4 border-navy-300 bg-navy-50" data-testid="client-view-banner">
        <Eye />
        <AlertTitle>Vista del cliente · solo lectura</AlertTitle>
        <AlertDescription>
          Ves lo mismo que {p ? `${p.first_name} ${p.last_name}` : u.email} en su cuenta, sin poder operar en su nombre. Esta consulta queda registrada en la auditoría con tu usuario.
          {!canOrders && " Tu rol no incluye ver operaciones."}
        </AlertDescription>
      </Alert>

      {/* Marco que imita la ventana del cliente */}
      <div className="overflow-hidden rounded-2xl border-4 border-navy-900/10 bg-navy-50/40" data-testid="client-view">
        <div className="flex items-center justify-between border-b bg-white px-5 py-3">
          <span className="text-sm font-semibold text-navy-950">APRADA REMIT · {t.account.title}</span>
          <span className="text-xs text-muted-foreground">{u.email}</span>
        </div>
        <div className="space-y-6 p-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-navy-950">{format(t.account.hello, { name: p?.first_name ?? "" })}</h2>
              <p className="text-sm text-muted-foreground">{t.account.title}</p>
            </div>
            <Button disabled title="Solo lectura"><Send />{t.account.newTransfer}</Button>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader>
                <CardDescription className="flex items-center gap-2"><ShieldCheck className="size-4" />{t.account.verification}</CardDescription>
                <CardTitle><Badge variant={KYC_TONE[kyc]} data-testid="client-view-kyc">{t.account.kyc[kyc]}</Badge></CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                {lastKyc?.status === "rejected" && lastKyc.rejection_reason ? <>Motivo que ve el cliente: «{lastKyc.rejection_reason}»</> :
                  lastKyc ? <>Última verificación enviada {formatMadrid(lastKyc.submitted_at)}</> : "No ha enviado documentación."}
                {u.status !== "active" && <p className="mt-1 text-destructive">Cuenta: {u.status}</p>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription className="flex items-center gap-2"><Send className="size-4" />{t.account.operations}</CardDescription>
                <CardTitle className="tabular text-3xl">{canOrders ? (orders ?? []).length : "—"}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader>
                <CardDescription className="flex items-center gap-2"><Users className="size-4" />{t.account.beneficiaries}</CardDescription>
                <CardTitle className="tabular text-3xl">{canBens ? (bens ?? []).length : "—"}</CardTitle>
              </CardHeader>
            </Card>
          </div>

          {(quotes ?? []).length > 0 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Cotizaciones vigentes</CardTitle><CardDescription>Garantizadas hasta su caducidad.</CardDescription></CardHeader>
              <CardContent>
                <ul className="divide-y rounded-lg border text-sm">
                  {quotes!.map((q) => (
                    <li key={q.id} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                      <span className="font-mono text-xs">{q.reference}</span>
                      <span className="tabular">{formatMoney(q.send_amount, q.source_currency as CurrencyCode)} → {formatMoney(q.receive_amount, q.payout_currency as CurrencyCode)}</span>
                      <span className="text-xs text-muted-foreground">caduca {formatMadrid(q.expires_at)}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {canOrders && (
            <div className="space-y-2">
              <h3 className="font-semibold text-navy-950">Operaciones</h3>
              {(orders ?? []).length === 0 ? (
                <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">Todavía no has hecho ningún envío.</CardContent></Card>
              ) : (
                <ul className="space-y-2" data-testid="client-view-orders">
                  {orders!.map((o) => {
                    const b = statusBadge(o.status);
                    const ben = describeSnapshot(o.beneficiary_snapshot as BeneficiarySnapshot);
                    const active = o.id === selected?.id;
                    return (
                      <li key={o.id}>
                        <Link href={active ? `/admin/clientes/${id}/vista` : `/admin/clientes/${id}/vista?op=${o.id}`} scroll={false}
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4 hover:border-navy-300 ${active ? "border-navy-900 ring-1 ring-navy-900" : ""}`}>
                          <div className="min-w-0">
                            <p className="font-medium">{ben.name}</p>
                            <p className="text-xs text-muted-foreground">{o.reference} · {formatMadrid(o.created_at)} · {o.payment_method === "card" ? "Tarjeta" : "Transferencia"}</p>
                          </div>
                          <div className="flex items-center gap-4">
                            <div className="text-right">
                              <p className="font-semibold tabular">{formatMoney(o.receive_amount, o.payout_currency as CurrencyCode)}</p>
                              <p className="text-xs text-muted-foreground tabular">{formatMoney(o.send_amount, o.source_currency as CurrencyCode)}</p>
                            </div>
                            <Badge variant={b.variant}>{b.label}</Badge>
                          </div>
                        </Link>
                        {active && (
                          <div className="mt-2 grid gap-4 rounded-xl border bg-white p-4 text-sm md:grid-cols-2" data-testid="client-view-order">
                            <div className="space-y-2">
                              <p className="font-medium">Lo que ve el cliente</p>
                              <dl className="space-y-1">
                                <Row k="Envía" v={formatMoney(o.send_amount, o.source_currency as CurrencyCode)} />
                                <Row k="Comisión" v={formatMoney(o.fee_amount, o.source_currency as CurrencyCode)} />
                                <Row k="Tasa" v={`1 ${o.source_currency} = ${formatRate(o.rate_applied)} ${o.payout_currency}`} />
                                <Row k="Recibe" v={formatMoney(o.receive_amount, o.payout_currency as CurrencyCode)} />
                                <Row k="Beneficiario" v={`${ben.name} · ${ben.account}`} />
                                {o.status === "pending_payment" && <Row k="Pagar antes de" v={formatMadrid(o.payment_due_at)} />}
                                {o.payment_method === "bank_transfer" && (o.payment_instructions as PaymentInstructions | null)?.concept && (
                                  <Row k="Concepto de pago" v={(o.payment_instructions as PaymentInstructions).concept} />
                                )}
                                {(payouts ?? []).map((po) => {
                                  const url = o.payout_currency === "USDT" ? explorerTxUrl((o.beneficiary_snapshot as BeneficiarySnapshot).crypto_network ?? null, po.bank_reference) : null;
                                  return <Row key={po.bank_reference} k={o.payout_currency === "USDT" ? "Transacción" : "Pago realizado"} v={url ? <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-xs hover:underline">{po.bank_reference.slice(0, 10)}…<ExternalLink className="size-3" /></a> : formatMadrid(po.paid_at)} />;
                                })}
                              </dl>
                              <Button asChild size="sm" variant="outline"><Link href={`/admin/operaciones/${o.id}`}>Abrir en el Back Office</Link></Button>
                            </div>
                            <div>
                              <p className="mb-2 font-medium">Seguimiento</p>
                              <ol className="space-y-1.5" data-testid="client-view-timeline">
                                {(history ?? []).map((h) => (
                                  <li key={h.id} className="flex justify-between gap-3">
                                    <span className="min-w-0">{ORDER_STATUS_LABELS[h.to_status as OrderStatus]?.es ?? h.to_status}{h.reason && <span className="block text-xs break-all text-muted-foreground">{h.reason}</span>}</span>
                                    <span className="shrink-0 text-xs text-muted-foreground tabular">{formatMadrid(h.created_at)}</span>
                                  </li>
                                ))}
                              </ol>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {canBens && (
            <Card>
              <CardHeader><CardTitle className="text-base">{t.account.beneficiaries}</CardTitle></CardHeader>
              <CardContent>
                {(bens ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Sin beneficiarios.</p> : (
                  <ul className="divide-y rounded-lg border text-sm" data-testid="client-view-beneficiaries">
                    {bens!.map((b) => {
                      const cur = b.beneficiary_accounts.find((a) => a.is_current);
                      return (
                        <li key={b.id} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                          <span className="font-medium">{b.first_name} {b.last_name}{b.alias ? ` · ${b.alias}` : ""}</span>
                          <span className="text-muted-foreground">{cur ? describeAccount(cur) : "—"}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium">{v}</dd></div>;
}
