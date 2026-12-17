import Link from "next/link";
import { redirect } from "next/navigation";
import { ExternalLink, Eye, Search } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";

export const metadata = { title: "Vista del cliente" };

/**
 * Punto de entrada de atención al cliente: busca por email o por referencia de operación (YU-…)
 * y abre la vista de solo lectura de ese cliente. También permite abrir la web pública.
 */
export default async function ClientViewSearch({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const access = await requireStaff("clients.read");
  const { q: raw = "" } = await searchParams;
  const q = raw.trim().slice(0, 120);
  const supabase = await createClient();
  let matches: { id: string; email: string; name: string }[] = [];
  let searched = false;

  if (q.length >= 3) {
    searched = true;
    if (/^(AR|YU)-[A-Z0-9-]+$/i.test(q) && can(access, "orders.read")) {
      const { data: o } = await supabase.from("remittance_orders").select("id, user_id").eq("reference", q.toUpperCase()).maybeSingle();
      if (o) redirect(`/admin/clientes/${o.user_id}/vista?op=${o.id}`);
    } else {
      // Solo caracteres seguros para el filtro (evita inyectar operadores en la consulta)
      const term = q.replace(/[^a-zA-Z0-9@._+-]/g, "");
      if (term.length >= 3) {
        const { data } = await supabase.from("users").select("id, email, user_profiles(first_name, last_name)")
          .eq("account_type", "client").ilike("email", `%${term}%`).order("created_at", { ascending: false }).limit(20);
        matches = (data ?? []).map((u) => {
          const p = (Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles) as { first_name: string; last_name: string } | null;
          return { id: u.id, email: u.email, name: p ? `${p.first_name} ${p.last_name}` : "" };
        });
        if (matches.length === 1) redirect(`/admin/clientes/${matches[0].id}/vista`);
      }
    }
  }

  return (
    <>
      <PageHeader
        title="Vista del cliente"
        description="Comprueba lo que ve un cliente en su cuenta (solo lectura) o abre la web pública."
        actions={<Button asChild variant="outline"><a href="/" target="_blank" rel="noopener noreferrer"><ExternalLink />Abrir web pública</a></Button>}
      />
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle className="text-base">Buscar cliente</CardTitle>
          <CardDescription>Por email (o parte de él) o por referencia de operación (YU-…). Cada vista queda registrada en la auditoría.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="flex gap-2" data-testid="client-view-search">
            <Input name="q" defaultValue={q} placeholder="cliente@email.com o YU-261217-…" aria-label="Email o referencia" autoComplete="off" />
            <Button type="submit"><Search />Buscar</Button>
          </form>
          {searched && matches.length === 0 && <p className="text-sm text-muted-foreground">Sin resultados.</p>}
          {matches.length > 1 && (
            <ul className="divide-y rounded-lg border text-sm">
              {matches.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-2">
                  <span><span className="font-medium">{m.name || "—"}</span> <span className="text-muted-foreground">{m.email}</span></span>
                  <Button asChild size="sm" variant="ghost"><Link href={`/admin/clientes/${m.id}/vista`}><Eye />Ver</Link></Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
