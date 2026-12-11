import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, Circle, Lock, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/money";
import { formatMadrid } from "@/lib/time";
import { maskIdentifier } from "@/lib/crypto";
import { requireUser } from "@/modules/access/guards";
import { KYC_TONE, type KycStatus } from "@/modules/kyc/status";
import { EXPRESS_PRIVACY_NOTICE, EXPRESS_PRIVACY_TITLE } from "@/modules/express/notice";
import { IdentityForm } from "../perfil/profile-forms";
import { KycUploader } from "../verificacion/kyc-uploader";
import { CompleteRegistrationForm } from "./complete-form";

export const metadata = { title: "Envío exprés" };

type Status = { is_express: boolean; orders_used: number; orders_max: number; amount_used: string; amount_max: string;
  beneficiaries_used: number; beneficiaries_max: number; kyc_valid_until: string | null; quarter_start: string };

export default async function ExpressHome() {
  const user = await requireUser("/cuenta/expres");
  const supabase = await createClient();
  const [{ data: st }, { data: u }, { data: p }, { data: last }] = await Promise.all([
    supabase.rpc("my_express_status").single(),
    supabase.from("users").select("kyc_status").eq("id", user.id).single(),
    supabase.from("user_profiles").select("document_type, document_country, document_last4, date_of_birth").eq("user_id", user.id).single(),
    supabase.from("identity_verifications").select("status, rejection_reason").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const s = st as Status | null;
  if (!s?.is_express) redirect("/cuenta");
  const kyc = (u?.kyc_status ?? "not_started") as KycStatus;
  const expired = kyc === "approved" && s.kyc_valid_until && new Date(s.kyc_valid_until) < new Date();
  const hasDoc = Boolean(p?.document_last4 && p?.date_of_birth);
  const verified = kyc === "approved" && !expired;
  const canSubmit = ["not_started", "rejected", "expired"].includes(kyc) || expired;
  const steps = [
    { done: hasDoc, title: "Tu documento de identidad" },
    { done: verified, title: "Verificación (documento y selfie)" },
    { done: s.orders_used > 0, title: "Tu envío" },
  ];
  const left = Math.max(Number(s.amount_max) - Number(s.amount_used), 0);

  return (
    <div className="space-y-6" data-testid="express-home">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-navy-950">Envío exprés</h1>
          <p className="text-sm text-muted-foreground">Sin contraseña: la próxima vez entra con un código en tu email.</p>
        </div>
        <Badge variant={KYC_TONE[kyc]}>{verified ? "Identidad verificada" : kyc === "pending" || kyc === "in_review" ? "Verificación en revisión" : "Sin verificar"}</Badge>
      </div>

      <ol className="grid gap-2 sm:grid-cols-3" data-testid="express-steps">
        {steps.map((st, i) => (
          <li key={st.title} className={`flex items-center gap-2 rounded-xl border bg-white p-3 text-sm ${st.done ? "border-success/40" : ""}`}>
            {st.done ? <CheckCircle2 className="size-4 text-success" /> : <Circle className="size-4 text-muted-foreground" />}
            <span>{i + 1}. {st.title}</span>
          </li>
        ))}
      </ol>

      {!hasDoc && (
        <Card>
          <CardHeader><CardTitle>1. Tu documento de identidad</CardTitle><CardDescription>El número se guarda cifrado. No pedimos tu dirección.</CardDescription></CardHeader>
          <CardContent><IdentityForm profile={{ documentType: p?.document_type ?? null, documentCountry: p?.document_country ?? null, dateOfBirth: p?.date_of_birth ?? null }} documentMask={null} /></CardContent>
        </Card>
      )}

      {hasDoc && !verified && (
        <Card>
          <CardHeader>
            <CardTitle>2. Verificación</CardTitle>
            <CardDescription>
              {expired ? "Tu verificación tiene más de 12 meses: vuelve a subir tu documento y una selfie." :
                kyc === "rejected" && last?.rejection_reason ? `Rechazada: ${last.rejection_reason}. Corrígelo y vuelve a enviarla.` :
                "Foto de tu documento y una selfie sosteniéndolo. Vale 12 meses; la selfie se borra tras la verificación."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {canSubmit ? <KycUploader /> : <p className="text-sm text-muted-foreground">Documentación en revisión. Te avisaremos aquí (suele tardar menos de 24 h laborables).</p>}
            <p className="mt-3 text-xs text-muted-foreground">Documento: {p?.document_type} · {p?.document_country} {maskIdentifier(p?.document_last4)}</p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">3. Tu envío</CardTitle>
          <CardDescription>Límites del trimestre (desde el {new Date(s.quarter_start).toLocaleDateString("es-ES")}).</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-3" data-testid="express-usage">
            <Usage k="Envíos" used={s.orders_used} max={s.orders_max} />
            <Usage k="Importe" used={Number(s.amount_used)} max={Number(s.amount_max)} money />
            <Usage k="Beneficiarios" used={s.beneficiaries_used} max={s.beneficiaries_max} />
          </dl>
          {verified && s.kyc_valid_until && <p className="text-xs text-muted-foreground">Verificación válida hasta el {formatMadrid(s.kyc_valid_until)}.</p>}
          <div className="flex flex-wrap gap-2">
            {verified ? (
              <Button asChild><Link href="/cuenta/enviar"><Send />Nuevo envío (te quedan {formatMoney(left, "EUR")})</Link></Button>
            ) : (
              <Button disabled><Send />Nuevo envío</Button>
            )}
            <Button asChild variant="outline"><Link href="/cuenta/operaciones">Ver mis envíos</Link></Button>
          </div>
          {!verified && <p className="text-xs text-muted-foreground">Puedes ver cotizaciones, pero para confirmar un envío necesitas la verificación aprobada.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">¿Vas a enviar más a menudo?</CardTitle>
          <CardDescription>Añade tu dirección y una contraseña y tu cuenta pasa a ser completa, sin los límites del envío exprés. Conservas tu verificación y tus envíos.</CardDescription>
        </CardHeader>
        <CardContent><CompleteRegistrationForm /></CardContent>
      </Card>

      <div className="flex gap-3 rounded-xl border bg-white p-4 text-sm">
        <Lock className="mt-0.5 size-4 shrink-0 text-navy-700" />
        <p className="leading-relaxed text-muted-foreground"><strong className="text-foreground">{EXPRESS_PRIVACY_TITLE}</strong> {EXPRESS_PRIVACY_NOTICE}</p>
      </div>
    </div>
  );
}

function Usage({ k, used, max, money }: { k: string; used: number; max: number; money?: boolean }) {
  const pct = Math.min(100, Math.round((used / max) * 100));
  return (
    <div className="rounded-lg border p-3">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="mt-1 font-medium tabular">{money ? `${formatMoney(used, "EUR")} de ${formatMoney(max, "EUR")}` : `${used} de ${max}`}</dd>
      <div className="mt-2 h-1.5 rounded-full bg-navy-100"><div className={`h-1.5 rounded-full ${pct >= 100 ? "bg-destructive" : "bg-navy-700"}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
