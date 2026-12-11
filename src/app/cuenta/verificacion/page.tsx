import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { getDictionary } from "@/lib/i18n";
import { requireUser } from "@/modules/access/guards";
import { KYC_TONE, type KycStatus } from "@/modules/kyc/status";
import { KycUploader } from "./kyc-uploader";

export default async function VerificationPage() {
  const user = await requireUser("/cuenta/verificacion");
  const { t } = await getDictionary();
  const supabase = await createClient();
  const [{ data: account }, { data: p }, { data: last }] = await Promise.all([
    supabase.from("users").select("kyc_status, is_express").eq("id", user.id).single(),
    supabase.from("user_profiles").select("document_last4, date_of_birth, address_line1, city, postal_code, phone, country_of_residence").eq("user_id", user.id).single(),
    supabase.from("identity_verifications").select("status, submitted_at, reviewed_at, rejection_reason").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const kyc = (account?.kyc_status ?? "not_started") as KycStatus;
  // Envío exprés: sin dirección postal (minimización); el resto, igual
  const profileComplete = Boolean(p?.document_last4 && p?.date_of_birth && p?.phone && p?.country_of_residence &&
    (account?.is_express || (p?.address_line1 && p?.city && p?.postal_code)));
  const canSubmit = ["not_started", "rejected", "expired"].includes(kyc);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-navy-950">Verificación de identidad</h1>
          <p className="text-sm text-muted-foreground">Revisamos tu documentación manualmente. Suele tardar menos de 24 horas laborables.</p>
        </div>
        <Badge variant={KYC_TONE[kyc]}><ShieldCheck className="size-3.5" />{t.account.kyc[kyc]}</Badge>
      </div>

      {kyc === "rejected" && last?.rejection_reason && (
        <Alert variant="destructive">
          <AlertTitle>Verificación rechazada</AlertTitle>
          <AlertDescription>{last.rejection_reason}. Puedes corregirlo y volver a enviarla.</AlertDescription>
        </Alert>
      )}
      {(kyc === "pending" || kyc === "in_review") && (
        <Alert>
          <AlertTitle>Documentación en revisión</AlertTitle>
          <AlertDescription>Enviada el {last?.submitted_at ? new Date(last.submitted_at).toLocaleString("es-ES", { timeZone: "Europe/Madrid" }) : "—"}. Te avisaremos en la app.</AlertDescription>
        </Alert>
      )}
      {kyc === "approved" && (
        <Alert variant="success">
          <AlertTitle>Identidad verificada</AlertTitle>
          <AlertDescription>Ya puedes enviar dinero a Venezuela.</AlertDescription>
        </Alert>
      )}

      {canSubmit && (
        <Card>
          <CardHeader>
            <CardTitle>Sube tu documentación</CardTitle>
            <CardDescription>
              Los ficheros se guardan en un almacenamiento privado y solo los ve el equipo de cumplimiento.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {profileComplete ? (
              <KycUploader />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <p>Primero completa tu perfil: teléfono, dirección, documento y fecha de nacimiento.</p>
                <Button asChild><Link href="/cuenta/perfil">Completar perfil</Link></Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
