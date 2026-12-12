import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CreditCard, ExternalLink, FileText, Landmark, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { OrderTimeline, UpcomingSteps } from "@/components/orders/timeline";
import { createClient } from "@/lib/supabase/server";
import { formatMoney, formatRate } from "@/lib/money";
import { formatMadrid } from "@/lib/time";
import { requireUser } from "@/modules/access/guards";
import { describeSnapshot, PAYMENT_DETAIL_LABELS, type BeneficiarySnapshot, type PaymentInstructions } from "@/modules/orders/display";
import { HAPPY_PATH, statusBadge, type OrderStatus } from "@/modules/orders/status";
import { QuoteCountdown } from "../../cotizaciones/[id]/countdown";
import { ProofUploader } from "./proof-uploader";
import { CancelOrderForm } from "./cancel-form";
import { PayWithCardForm } from "./pay-card-form";
import { explorerTxUrl } from "@/modules/beneficiaries/wallet";
import { publicEnv } from "@/lib/env";
import { trackingToken } from "@/modules/express/server";
import { TrackingLink } from "./tracking-link";

const PROOF_LABEL = { uploaded: "Pendiente de revisión", accepted: "Aceptado", rejected: "Rechazado" } as const;

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pago?: string }>;
}) {
  const { id } = await params;
  const { pago } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  await requireUser(`/cuenta/operaciones/${id}`);
  const supabase = await createClient();
  const [{ data: o }, { data: history }, { data: proofs }, { data: payouts }, { data: serverTime }] = await Promise.all([
    supabase
      .from("remittance_orders")
      .select("id, reference, status, source_currency, payout_currency, payment_method, send_amount, fee_amount, net_amount, rate_applied, receive_amount, beneficiary_snapshot, payment_instructions, payment_due_at, created_at, cancel_reason")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("order_status_history").select("id, from_status, to_status, reason, created_at").eq("order_id", id).order("created_at").order("id"),
    supabase.from("payment_proofs").select("id, storage_path, original_filename, status, review_notes, created_at").eq("order_id", id).order("created_at"),
    supabase.from("payout_proofs").select("id, storage_path, bank_reference, paid_at").eq("order_id", id),
    supabase.rpc("server_time"),
  ]);
  if (!o) notFound();

  const status = o.status as OrderStatus;
  const badge = statusBadge(status);
  const cur = o.source_currency as "EUR" | "USD" | "CAD";
  const pay = o.payout_currency as "VES" | "USDT";
  const isCard = o.payment_method === "card";
  const network = (o.beneficiary_snapshot as BeneficiarySnapshot).crypto_network ?? null;
  const ben = describeSnapshot(o.beneficiary_snapshot as BeneficiarySnapshot);
  const pi = o.payment_instructions as PaymentInstructions;
  const serverNow = new Date(serverTime as string).getTime();
  const canUpload = !isCard && ["pending_payment", "proof_uploaded", "payment_not_found"].includes(status)
    && !(status === "pending_payment" && new Date(o.payment_due_at).getTime() <= serverNow);
  const idx = HAPPY_PATH.indexOf(status);
  const upcoming = idx >= 0 ? HAPPY_PATH.slice(idx + 1) : [];
  // Razón visible al cliente para estados problemáticos (la escribe el operador)
  const lastReason = [...(history ?? [])].reverse().find((h) => h.to_status === status)?.reason;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/cuenta/operaciones" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />Operaciones
      </Link>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardDescription>Operación {o.reference}</CardDescription>
              <CardTitle className="mt-1 text-3xl tabular">{formatMoney(o.receive_amount, pay)}</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">para {ben.name}</p>
            </div>
            <Badge variant={badge.variant} data-testid="order-status">{badge.label}</Badge>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <dl className="divide-y rounded-lg border text-sm">
            <Row k="Envías" v={formatMoney(o.send_amount, cur)} />
            <Row k="Comisión" v={formatMoney(o.fee_amount, cur)} />
            <Row k="Importe convertido" v={formatMoney(o.net_amount, cur)} />
            <Row k="Tasa aplicada" v={`1 ${cur} = ${formatRate(o.rate_applied)} ${pay}`} />
            <Row k="Forma de pago" v={isCard ? "Tarjeta (Stripe)" : "Transferencia bancaria"} />
          </dl>
          <div className="space-y-1 rounded-lg border bg-navy-50/50 p-3 text-sm">
            <p className="font-medium">{ben.name}</p>
            <p className="text-muted-foreground">{ben.document}</p>
            <p className="text-muted-foreground">{ben.account}</p>
            <p className="pt-1 text-xs text-muted-foreground">Datos congelados al confirmar el envío.</p>
          </div>
        </CardContent>
      </Card>

      {["payment_not_found", "payment_rejected", "under_review", "refund_pending", "cancelled"].includes(status) && lastReason && (
        <Alert variant={status === "cancelled" ? "default" : "warning"}>
          <TriangleAlert />
          <AlertTitle>{badge.label}</AlertTitle>
          <AlertDescription>{lastReason}</AlertDescription>
        </Alert>
      )}

      {pago === "ok" && isCard && (
        <Alert variant="success">
          <AlertTitle>Pago recibido por Stripe</AlertTitle>
          <AlertDescription>
            En cuanto Stripe nos confirme el cobro, la operación pasará a revisión. Puede tardar unos segundos: recarga la página si no cambia.
          </AlertDescription>
        </Alert>
      )}
      {pago === "cancelado" && isCard && status === "pending_payment" && (
        <Alert>
          <AlertDescription>Has salido del pago con tarjeta sin completarlo. Puedes intentarlo de nuevo antes de que venza el plazo.</AlertDescription>
        </Alert>
      )}

      {status === "pending_payment" && isCard && (
        <Card data-testid="card-payment">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg"><CreditCard className="size-5" />Pago con tarjeta</CardTitle>
                <CardDescription>
                  Pagarás {formatMoney(o.send_amount, cur)} en la página segura de Stripe. No guardamos los datos de tu tarjeta.
                </CardDescription>
              </div>
              <QuoteCountdown expiresAt={o.payment_due_at} serverNow={serverNow} expiredLabel="Plazo vencido" testId="payment-countdown" warnBelowSeconds={900} />
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Alert variant="warning">
              <AlertTitle>Entorno de demostración</AlertTitle>
              <AlertDescription>Stripe está en modo de prueba: usa la tarjeta 4242 4242 4242 4242 con cualquier fecha futura y CVC. No se cobra nada real.</AlertDescription>
            </Alert>
            <PayWithCardForm orderId={o.id} />
          </CardContent>
        </Card>
      )}

      {status === "pending_payment" && !isCard && (
        <Card data-testid="payment-instructions">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg"><Landmark className="size-5" />Instrucciones de pago</CardTitle>
                <CardDescription>Haz una transferencia por el importe exacto e indica el concepto.</CardDescription>
              </div>
              <QuoteCountdown expiresAt={o.payment_due_at} serverNow={serverNow} expiredLabel="Plazo vencido" testId="payment-countdown" warnBelowSeconds={900} />
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Alert variant="warning">
              <AlertTitle>Entorno de demostración</AlertTitle>
              <AlertDescription>
                {pi.details?.notice ?? "Estos datos son de prueba. No realices ninguna transferencia real."}
              </AlertDescription>
            </Alert>
            <dl className="divide-y rounded-lg border text-sm">
              <Row k="Importe exacto" v={formatMoney(pi.amount, pi.currency)} />
              <Row k="Concepto" v={pi.concept} mono />
              <Row k="Beneficiario de la transferencia" v={pi.holder} />
              <Row k="Banco" v={pi.bank} />
              {Object.entries(pi.details ?? {})
                .filter(([k]) => k !== "notice" && k !== "holder" && k !== "bank")
                .map(([k, v]) => <Row key={k} k={PAYMENT_DETAIL_LABELS[k] ?? k} v={v} mono />)}
              <Row k="Paga antes de" v={`${formatMadrid(o.payment_due_at)} (hora de Madrid)`} />
            </dl>
          </CardContent>
        </Card>
      )}

      {(canUpload || (proofs ?? []).length > 0) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Comprobante de pago</CardTitle>
            <CardDescription>
              {status === "payment_not_found"
                ? "No hemos localizado tu pago. Sube un comprobante más claro (debe verse importe, fecha y concepto)."
                : "Cuando hayas pagado, sube el justificante de la transferencia."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {(proofs ?? []).length > 0 && (
              <ul className="divide-y rounded-lg border text-sm" data-testid="proofs-list">
                {proofs!.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                    <a
                      href={`/api/orders/file?bucket=payment-proofs&path=${encodeURIComponent(p.storage_path)}`}
                      target="_blank"
                      rel="noopener"
                      className="inline-flex items-center gap-2 hover:underline"
                    >
                      <FileText className="size-4" />{p.original_filename}
                    </a>
                    <span className="flex items-center gap-2">
                      {p.review_notes && <span className="text-xs text-muted-foreground">{p.review_notes}</span>}
                      <Badge variant={p.status === "accepted" ? "success" : p.status === "rejected" ? "destructive" : "secondary"}>
                        {PROOF_LABEL[p.status as keyof typeof PROOF_LABEL]}
                      </Badge>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {canUpload && <ProofUploader orderId={o.id} />}
          </CardContent>
        </Card>
      )}

      {(payouts ?? []).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{pay === "USDT" ? "Envío de USDT" : "Pago en Venezuela"}</CardTitle>
            <CardDescription>{pay === "USDT" ? "Transacción en la red y justificante." : "Justificante de la transferencia al beneficiario."}</CardDescription>
          </CardHeader>
          <CardContent>
            {payouts!.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                {pay === "USDT" && p.bank_reference && explorerTxUrl(network, p.bank_reference) ? (
                  <a href={explorerTxUrl(network, p.bank_reference)!} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-xs break-all text-navy-800 hover:underline">
                    Tx {p.bank_reference.slice(0, 10)}…{p.bank_reference.slice(-6)}<ExternalLink className="size-3.5" />
                  </a>
                ) : (
                  <span>Referencia {p.bank_reference}</span>
                )}
                <span>{formatMadrid(p.paid_at)}</span>
                <a
                  href={`/api/orders/file?bucket=payout-proofs&path=${encodeURIComponent(p.storage_path)}`}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-1 text-navy-800 hover:underline"
                >
                  <FileText className="size-4" />Ver justificante
                </a>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="text-lg">Seguimiento</CardTitle></CardHeader>
        <CardContent>
          <OrderTimeline history={history ?? []} showReasons={false} />
          <UpcomingSteps steps={upcoming} />
          <div className="mt-4 border-t pt-4">
            <TrackingLink url={`${publicEnv.NEXT_PUBLIC_SITE_URL}/seguimiento/${o.reference}/${trackingToken(o.id)}`} />
          </div>
        </CardContent>
      </Card>

      {status === "pending_payment" && <CancelOrderForm orderId={o.id} />}
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-4 py-2.5">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className={mono ? "font-mono text-[13px] font-medium" : "font-medium tabular"}>{v}</dd>
    </div>
  );
}
