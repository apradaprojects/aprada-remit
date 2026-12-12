import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ShieldAlert, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { formatMoney, formatRate } from "@/lib/money";
import { maskIdentifier } from "@/lib/crypto";
import { requireUser } from "@/modules/access/guards";
import { describeAccount } from "@/modules/beneficiaries/display";
import { cardPaymentAvailable } from "@/modules/payments/availability";
import { cancelQuoteAction } from "../../enviar/actions";
import { QuoteCountdown } from "./countdown";
import { RenewQuoteForm } from "./renew-form";
import { ConfirmOrderForm } from "./confirm-form";

const STATUS_LABEL = { issued: "Vigente", accepted: "Aceptada", expired: "Vencida", cancelled: "Descartada" } as const;

export default async function QuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ beneficiario?: string }>;
}) {
  const { id } = await params;
  const { beneficiario } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const user = await requireUser(`/cuenta/cotizaciones/${id}`);
  const supabase = await createClient();
  // Columnas explícitas: el cliente no tiene permiso sobre margen ni tasa de referencia.
  const [{ data: q }, { data: serverTime }, { data: me }, { data: myBens }, { data: order }] = await Promise.all([
    supabase
      .from("quotes")
      .select("id, reference, source_currency, payout_currency, send_amount, fee_amount, net_amount, rate_applied, receive_amount, status, created_at, expires_at")
      .eq("id", id)
      .maybeSingle(),
    supabase.rpc("server_time"),
    supabase.from("users").select("kyc_status").eq("id", user.id).single(),
    supabase
      .from("beneficiaries")
      .select("id, first_name, last_name, beneficiary_accounts(payout_method, bank_code, account_type, account_last4, pago_movil_phone, crypto_network, wallet_address_hint, is_current)")
      .eq("is_archived", false)
      .order("created_at", { ascending: false }),
    supabase.from("remittance_orders").select("id").eq("quote_id", id).maybeSingle(),
  ]);
  if (!q) notFound();

  const validBen = beneficiario && /^[0-9a-f-]{36}$/.test(beneficiario) ? beneficiario : undefined;
  const { data: ben } = validBen
    ? await supabase
        .from("beneficiaries")
        .select("id, first_name, last_name, document_type, document_last4, beneficiary_accounts(payout_method, bank_code, account_type, account_last4, pago_movil_phone, crypto_network, wallet_address_hint, is_current)")
        .eq("id", validBen)
        .maybeSingle()
    : { data: null };
  const account = ben?.beneficiary_accounts.find((a) => a.is_current);

  const serverNow = new Date(serverTime as string).getTime();
  const expired = q.status === "expired" || (q.status === "issued" && new Date(q.expires_at).getTime() <= serverNow);
  const status = expired ? "expired" : (q.status as keyof typeof STATUS_LABEL);
  const cur = q.source_currency as "EUR" | "USD" | "CAD";
  const pay = q.payout_currency as "VES" | "USDT";
  const kycApproved = me?.kyc_status === "approved";
  const cardAvailable = status === "issued" && kycApproved ? await cardPaymentAvailable(cur) : false;
  const options = (myBens ?? [])
    .map((b) => {
      const acc = b.beneficiary_accounts.find((a) => a.is_current);
      // Solo beneficiarios que cobran en la moneda de la cotización (VES o USDT)
      if (!acc || (acc.payout_method === "crypto_wallet") !== (pay === "USDT")) return null;
      return { id: b.id, label: `${b.first_name} ${b.last_name} · ${describeAccount(acc)}` };
    })
    .filter((b): b is { id: string; label: string } => b !== null);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/cuenta/enviar" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />Enviar dinero
      </Link>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardDescription>Cotización {q.reference}</CardDescription>
              <CardTitle className="mt-1 text-3xl tabular">{formatMoney(q.receive_amount, pay)}</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                {pay === "USDT" ? "recibe tu beneficiario en su wallet USDT" : "recibe tu beneficiario en Venezuela"}
              </p>
            </div>
            {status === "issued" ? (
              <QuoteCountdown expiresAt={q.expires_at} serverNow={serverNow} />
            ) : (
              <Badge variant={status === "accepted" ? "success" : "muted"}>{STATUS_LABEL[status]}</Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="divide-y rounded-lg border text-sm">
            <Row k="Envías" v={formatMoney(q.send_amount, cur)} />
            <Row k="Comisión" v={formatMoney(q.fee_amount, cur)} />
            <Row k="Importe convertido" v={formatMoney(q.net_amount, cur)} />
            <Row k="Tasa garantizada" v={`1 ${cur} = ${formatRate(q.rate_applied)} ${pay}`} />
            <Row k="Válida hasta" v={new Date(q.expires_at).toLocaleTimeString("es-ES", { timeZone: "Europe/Madrid" }) + " (hora de Madrid)"} />
          </dl>
          {ben && (
            <div className="rounded-lg border bg-navy-50/50 p-3 text-sm">
              <p className="font-medium">{ben.first_name} {ben.last_name} · {ben.document_type}-{maskIdentifier(ben.document_last4)}</p>
              {account && <p className="text-muted-foreground">{describeAccount(account)}</p>}
            </div>
          )}
          {status === "expired" && (
            <Alert variant="warning">
              <AlertTitle>La cotización ha vencido</AlertTitle>
              <AlertDescription>Las tasas cambian: pide una nueva para ver el importe actualizado.</AlertDescription>
            </Alert>
          )}
          {status === "issued" && !kycApproved && (
            <Alert variant="warning">
              <ShieldAlert />
              <AlertTitle>Verifica tu identidad para enviar</AlertTitle>
              <AlertDescription>
                Antes de confirmar un envío necesitamos verificar tu identidad.{" "}
                <Link href="/cuenta/verificacion" className="underline">Ir a verificación</Link>
              </AlertDescription>
            </Alert>
          )}
          {status === "accepted" && order && (
            <Alert variant="success">
              <AlertTitle>Cotización aceptada</AlertTitle>
              <AlertDescription>
                Ya creaste la operación con esta cotización.{" "}
                <Link href={`/cuenta/operaciones/${order.id}`} className="underline">Ver operación</Link>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
        <CardFooter className="flex flex-col items-start gap-3">
          {status === "issued" && (
            <>
              {kycApproved && (
                <ConfirmOrderForm quoteId={q.id} beneficiaries={options} selectedId={validBen} payout={pay} cardAvailable={cardAvailable} />
              )}
              <form action={cancelQuoteAction}>
                <input type="hidden" name="quoteId" value={q.id} />
                <Button type="submit" variant="ghost"><X />Descartar cotización</Button>
              </form>
            </>
          )}
          {(status === "expired" || status === "cancelled") && (
            <RenewQuoteForm currency={q.source_currency} payoutCurrency={pay} amount={String(q.send_amount)} beneficiaryId={validBen} />
          )}
        </CardFooter>
      </Card>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4 px-4 py-2.5">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="font-medium tabular">{v}</dd>
    </div>
  );
}
