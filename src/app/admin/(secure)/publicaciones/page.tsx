import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { fmtRate } from "@/modules/reports/summary";
import type { FxOverviewRow } from "../fx/labels";
import { CreatePublicationForm, PublicationActions, ShareLinks } from "./forms";

export const metadata = { title: "Publicaciones" };

const STATUS = {
  draft: { label: "Borrador", variant: "muted" },
  approved: { label: "Aprobada", variant: "secondary" },
  active: { label: "Publicada", variant: "success" },
  disabled: { label: "Desactivada", variant: "destructive" },
  expired: { label: "Caducada", variant: "muted" },
} as const;

type Content = {
  indicators?: { name: string; base: string; quote: string; value: number }[];
  commercial_rates?: { currency: string; rate: number }[];
  note?: string;
};

export default async function PublicationsPage() {
  const access = await requireStaff("publications.read");
  const supabase = await createClient();
  const canManage = can(access, "publications.manage");
  const [{ data: pubs }, { data: overview }, { data: active }] = await Promise.all([
    supabase.from("public_rate_publications")
      .select("id, slug, title, content, status, expires_at, created_at, approved_at, disabled_reason, view_count")
      .order("created_at", { ascending: false }).limit(50),
    canManage ? supabase.rpc("admin_fx_overview") : Promise.resolve({ data: [] }),
    supabase.from("commercial_rates").select("source_currency").eq("status", "active"),
  ]);
  const site = publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const indicators = ((overview ?? []) as FxOverviewRow[])
    .filter((r) => r.is_enabled)
    .map((r) => ({ code: r.code, label: `${r.name} · ${fmtRate(r.last_value)}`, fresh: r.last_value != null && !r.is_stale }));

  return (
    <>
      <PageHeader title="Publicaciones de tasas" description="Páginas públicas con información autorizada: tasas APRADA activas e indicadores con dato actual. Nunca márgenes ni datos internos." />
      <Alert variant="info" className="mb-6">
        <AlertDescription>
          Los valores se toman en el momento de preparar el borrador y no se pueden editar. Cada publicación necesita aprobación
          y caduca sola. Una tasa publicada es orientativa: el cliente siempre opera con la cotización que confirma en la plataforma.
        </AlertDescription>
      </Alert>
      {canManage && (
        <Card className="mb-6">
          <CardHeader><CardTitle>Nueva publicación</CardTitle><CardDescription>Solo se pueden incluir indicadores con dato actual.</CardDescription></CardHeader>
          <CardContent><CreatePublicationForm indicators={indicators} hasCommercial={(active ?? []).length > 0} /></CardContent>
        </Card>
      )}
      <Card className="py-0">
        <Table data-testid="publications-table">
          <TableHeader>
            <TableRow><TableHead>Publicación</TableHead><TableHead>Contenido</TableHead><TableHead>Estado</TableHead><TableHead>Caduca</TableHead><TableHead className="text-right">Visitas</TableHead><TableHead className="text-right">Acciones</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {(pubs ?? []).map((p) => {
              const st = STATUS[p.status as keyof typeof STATUS];
              const c = p.content as Content;
              const url = `${site}/tasas/${p.slug}`;
              return (
                <TableRow key={p.id} data-status={p.status}>
                  <TableCell className="align-top">
                    <div className="font-medium">{p.title}</div>
                    <div className="text-xs text-muted-foreground">Preparada {formatMadrid(p.created_at)}</div>
                    {p.status === "active" && (
                      <div className="mt-2 space-y-1">
                        <Link href={`/tasas/${p.slug}`} target="_blank" className="text-xs text-brand-700 hover:underline" data-testid="publication-link">{url}</Link>
                        <ShareLinks url={url} text={p.title} />
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="align-top text-xs">
                    {c.commercial_rates?.map((r) => <div key={r.currency}>APRADA {r.currency}/VES: <span className="tabular">{fmtRate(r.rate)}</span></div>)}
                    {c.indicators?.map((i) => <div key={i.name} className="text-muted-foreground">{i.name}: <span className="tabular">{fmtRate(i.value)}</span></div>)}
                    {c.note && <div className="mt-1 italic text-muted-foreground">{c.note}</div>}
                  </TableCell>
                  <TableCell className="align-top">
                    <Badge variant={st.variant}>{st.label}</Badge>
                    {p.disabled_reason && <div className="mt-1 max-w-40 text-xs text-muted-foreground">{p.disabled_reason}</div>}
                  </TableCell>
                  <TableCell className="align-top text-muted-foreground">{formatMadrid(p.expires_at)}</TableCell>
                  <TableCell className="tabular align-top text-right">{p.view_count}</TableCell>
                  <TableCell className="align-top">{can(access, "publications.approve") && <PublicationActions id={p.id} status={p.status} />}</TableCell>
                </TableRow>
              );
            })}
            {(pubs ?? []).length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Aún no hay publicaciones.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
