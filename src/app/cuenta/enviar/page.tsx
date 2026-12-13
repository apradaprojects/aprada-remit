import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/modules/access/guards";
import { maskIdentifier } from "@/lib/crypto";
import { SendForm } from "./send-form";
import { currencyForCountry } from "@/lib/region";
import { detectSendCurrency } from "@/lib/region-server";

export default async function SendPage({ searchParams }: { searchParams: Promise<{ beneficiario?: string }> }) {
  const user = await requireUser("/cuenta/enviar");
  const { beneficiario } = await searchParams;
  const supabase = await createClient();
  const [{ data: account }, { data: profile }, { data: bens }, detectedCurrency] = await Promise.all([
    supabase.from("users").select("kyc_status").eq("id", user.id).single(),
    supabase.from("user_profiles").select("country_of_residence").eq("user_id", user.id).maybeSingle(),
    supabase.from("beneficiaries").select("id, first_name, last_name, alias, document_type, document_last4, beneficiary_accounts(payout_method, is_current)").eq("is_archived", false).order("created_at", { ascending: false }),
    detectSendCurrency(),
  ]);
  // Moneda inicial: la del país de residencia del cliente; si no consta, la detectada (elección previa o país de la conexión).
  const initialCurrency = currencyForCountry(profile?.country_of_residence) ?? detectedCurrency.currency;
  const beneficiaries = (bens ?? []).map((b) => ({
    id: b.id,
    label: `${b.alias ? `${b.alias} · ` : ""}${b.first_name} ${b.last_name} (${b.document_type}-${maskIdentifier(b.document_last4)})`,
    payout: (b.beneficiary_accounts.find((a) => a.is_current)?.payout_method === "crypto_wallet" ? "USDT" : "VES") as "VES" | "USDT",
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-navy-950">Enviar dinero</h1>
        <p className="text-sm text-muted-foreground">Calcula cuánto recibe tu beneficiario y fija la tasa durante 10 minutos.</p>
      </div>
      {account?.kyc_status !== "approved" && (
        <Alert variant="info">
          <AlertTitle>Verificación pendiente</AlertTitle>
          <AlertDescription>
            Puedes cotizar, pero para confirmar un envío necesitas <Link href="/cuenta/verificacion" className="underline">verificar tu identidad</Link>.
          </AlertDescription>
        </Alert>
      )}
      {beneficiaries.length === 0 && (
        <Alert>
          <AlertDescription>
            Aún no tienes beneficiarios. <Link href="/cuenta/beneficiarios/nuevo" className="underline">Añade uno</Link> para poder enviar.
          </AlertDescription>
        </Alert>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Nuevo envío</CardTitle>
          <CardDescription>Entorno DEMO: no se mueve dinero real.</CardDescription>
        </CardHeader>
        <CardContent>
          <SendForm initialCurrency={initialCurrency} beneficiaries={beneficiaries} initialBeneficiary={beneficiario} initialKey={randomUUID().replaceAll("-", "")} />
        </CardContent>
      </Card>
    </div>
  );
}
