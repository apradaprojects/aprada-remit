import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { getDictionary } from "@/lib/i18n";
import { maskIdentifier } from "@/lib/crypto";
import { requireUser } from "@/modules/access/guards";
import { KYC_TONE } from "@/modules/kyc/status";
import { IdentityForm, ProfileForm } from "./profile-forms";

export default async function ProfilePage() {
  const user = await requireUser("/cuenta/perfil");
  const { t } = await getDictionary();
  const supabase = await createClient();
  const [{ data: p }, { data: account }] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("first_name, last_name, phone, country_of_residence, address_line1, address_line2, city, postal_code, region, document_type, document_country, document_last4, date_of_birth, terms_accepted_at, terms_version")
      .eq("user_id", user.id)
      .single(),
    supabase.from("users").select("kyc_status").eq("id", user.id).single(),
  ]);
  const kyc = (account?.kyc_status ?? "not_started") as keyof typeof KYC_TONE;
  const identityLocked = ["pending", "in_review", "approved"].includes(kyc);

  const profile = {
    firstName: p?.first_name ?? null,
    lastName: p?.last_name ?? null,
    phone: p?.phone ?? null,
    country: p?.country_of_residence ?? null,
    addressLine1: p?.address_line1 ?? null,
    addressLine2: p?.address_line2 ?? null,
    city: p?.city ?? null,
    postalCode: p?.postal_code ?? null,
    region: p?.region ?? null,
    documentType: p?.document_type ?? null,
    documentCountry: p?.document_country ?? null,
    dateOfBirth: p?.date_of_birth ?? null,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-navy-950">{t.account.profile}</h1>
          <p className="text-sm text-muted-foreground">{user.email}</p>
        </div>
        <Badge variant={KYC_TONE[kyc]}><ShieldCheck className="size-3.5" />{t.account.kyc[kyc]}</Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Datos personales y dirección</CardTitle>
          <CardDescription>Se usan para verificar tu identidad y cumplir la normativa de prevención de blanqueo.</CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm profile={profile} nameLocked={identityLocked} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Documento de identidad</CardTitle>
          <CardDescription>
            El número se guarda cifrado; solo mostramos los últimos 4 caracteres.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {identityLocked ? (
            <dl className="divide-y text-sm">
              <Row k="Documento" v={`${p?.document_type ?? "—"} · ${p?.document_country ?? ""} ${maskIdentifier(p?.document_last4)}`} />
              <Row k="Fecha de nacimiento" v={p?.date_of_birth ? new Date(p.date_of_birth).toLocaleDateString("es-ES") : "—"} />
              <p className="pt-3 text-xs text-muted-foreground">Bloqueado mientras la verificación está en curso o aprobada.</p>
            </dl>
          ) : (
            <IdentityForm profile={profile} documentMask={p?.document_last4 ? maskIdentifier(p.document_last4) : null} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Verificación de identidad</CardTitle>
          <CardDescription>Necesaria antes de enviar dinero.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">Estado: <Badge variant={KYC_TONE[kyc]}>{t.account.kyc[kyc]}</Badge></p>
          <Button asChild variant="outline"><Link href="/cuenta/verificacion">Ir a verificación</Link></Button>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Términos aceptados: {p?.terms_accepted_at ? `${p.terms_version} · ${new Date(p.terms_accepted_at).toLocaleDateString("es-ES")}` : "—"}
      </p>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="grid grid-cols-[10rem_1fr] gap-4 py-3">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="font-medium">{v}</dd>
    </div>
  );
}
