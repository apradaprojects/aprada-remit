import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { getDictionary } from "@/lib/i18n";
import { requireUser } from "@/modules/access/guards";
import { maskIdentifier } from "@/lib/crypto";

export default async function ProfilePage() {
  const user = await requireUser("/cuenta/perfil");
  const { t } = await getDictionary();
  const supabase = await createClient();
  const { data: p } = await supabase
    .from("user_profiles")
    .select("first_name, last_name, phone, country_of_residence, document_type, document_last4, preferred_locale, terms_accepted_at, terms_version")
    .eq("user_id", user.id)
    .single();

  const rows: Array<[string, string]> = [
    [t.auth.firstName, p?.first_name ?? "—"],
    [t.auth.lastName, p?.last_name ?? "—"],
    [t.auth.email, user.email ?? "—"],
    [t.auth.phone, p?.phone ?? "—"],
    [t.auth.country, p?.country_of_residence ?? "—"],
    ["Documento", p?.document_type ? `${p.document_type} ${maskIdentifier(p.document_last4)}` : "—"],
    ["Términos", p?.terms_accepted_at ? `${p.terms_version} · ${new Date(p.terms_accepted_at).toLocaleDateString("es-ES")}` : "—"],
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.account.profile}</CardTitle>
        <CardDescription>La edición de datos personales y la verificación de identidad llegan en la Fase 2.</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="divide-y">
          {rows.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[10rem_1fr] gap-4 py-3 text-sm">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
