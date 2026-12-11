import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, ShieldCheck, Send, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { format, getDictionary } from "@/lib/i18n";
import { requireUser } from "@/modules/access/guards";
import { KYC_TONE } from "@/modules/kyc/status";


export default async function AccountHome() {
  const user = await requireUser();
  const { t } = await getDictionary();
  const supabase = await createClient();

  const [{ data: profile }, { data: account }, { count: ordersCount }, { count: beneficiariesCount }] = await Promise.all([
    supabase.from("user_profiles").select("first_name").eq("user_id", user.id).single(),
    supabase.from("users").select("kyc_status, is_express").eq("id", user.id).single(),
    supabase.from("remittance_orders").select("id", { count: "exact", head: true }),
    supabase.from("beneficiaries").select("id", { count: "exact", head: true }).eq("is_archived", false),
  ]);
  if (account?.is_express) redirect("/cuenta/expres");
  const kyc = (account?.kyc_status ?? "not_started") as keyof typeof KYC_TONE;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-navy-950">
            {format(t.account.hello, { name: profile?.first_name ?? "" })}
          </h1>
          <p className="text-sm text-muted-foreground">{t.account.title}</p>
        </div>
        <Button asChild>
          <Link href="/cuenta/enviar"><Send />{t.account.newTransfer}</Link>
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2"><ShieldCheck className="size-4" />{t.account.verification}</CardDescription>
            <CardTitle><Badge variant={KYC_TONE[kyc]}>{t.account.kyc[kyc]}</Badge></CardTitle>
          </CardHeader>
          <CardContent>
            <Link href="/cuenta/verificacion" className="inline-flex items-center gap-1 text-sm text-navy-800 hover:underline">
              {kyc === "approved" ? t.account.verification : "Verificar identidad"} <ArrowRight className="size-3.5" />
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2"><Send className="size-4" />{t.account.operations}</CardDescription>
            <CardTitle className="tabular text-3xl">{ordersCount ?? 0}</CardTitle>
          </CardHeader>
          <CardContent>
            <Link href="/cuenta/operaciones" className="inline-flex items-center gap-1 text-sm text-navy-800 hover:underline">
              {t.account.operations} <ArrowRight className="size-3.5" />
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2"><Users className="size-4" />{t.account.beneficiaries}</CardDescription>
            <CardTitle className="tabular text-3xl">{beneficiariesCount ?? 0}</CardTitle>
          </CardHeader>
          <CardContent>
            <Link href="/cuenta/beneficiarios" className="inline-flex items-center gap-1 text-sm text-navy-800 hover:underline">
              {t.account.beneficiaries} <ArrowRight className="size-3.5" />
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
