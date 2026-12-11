import { createHmac } from "node:crypto";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ipFrom } from "@/lib/client-ip";
import { isDemo } from "@/lib/env";
import { LIMITS, rateLimit } from "@/lib/rate-limit-server";
import { createSystemClient } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/server-env";
import { fmtDateTime, fmtRate } from "@/modules/reports/summary";

/**
 * Página pública de una publicación de tasas aprobada y activa. La lee el servidor con
 * la clave de sistema mediante una función que solo devuelve publicaciones activas y no
 * caducadas; la visita se registra con un resumen HMAC de la IP (nunca la IP en claro).
 */
type Publication = {
  title: string;
  expires_at: string;
  approved_at: string;
  content: {
    generated_at: string;
    valid_until?: string;
    note?: string;
    indicators?: { code: string; name: string; base: string; quote: string; value: number; observed_at: string }[];
    commercial_rates?: { currency: string; payout?: "VES" | "USDT"; rate: number; since: string }[];
  };
};

const load = cache(async (slug: string): Promise<Publication | null> => {
  if (!/^[0-9a-f]{18}$/.test(slug)) return null;
  const h = await headers();
  const ip = ipFrom(h);
  // Protege la BD frente a recorridos masivos (el slug tiene 72 bits: no es adivinable)
  if (!(await rateLimit("public_view", ip, ...LIMITS.publicView)).allowed) return null;
  const key = serverEnv().PUBLIC_VIEW_HASH_KEY ?? serverEnv().FIELD_HASH_KEY;
  const ipHash = createHmac("sha256", key).update(`view:${ip}`).digest("hex").slice(0, 32);
  const { data, error } = await createSystemClient().rpc("system_view_publication", {
    p_slug: slug, p_ip_hash: ipHash, p_user_agent: (h.get("user-agent") ?? "").slice(0, 300), p_referrer: (h.get("referer") ?? "").slice(0, 300) || null,
  });
  if (error || !data) return null;
  return data as Publication;
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await load((await params).slug);
  return {
    title: p ? p.title : "Publicación no disponible",
    robots: { index: false, follow: false },
  };
}

export default async function PublicRatesPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = await load((await params).slug);
  if (!p) notFound();
  const c = p.content;
  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:py-16" data-testid="public-rates">
      {isDemo && <p className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">Entorno de demostración: no se realizan operaciones reales.</p>}
      <h1 className="text-2xl font-semibold tracking-tight text-navy-950 sm:text-3xl">{p.title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Actualizado {fmtDateTime(c.generated_at)} (hora de Madrid) · válido hasta {fmtDateTime(p.expires_at)}</p>

      {c.commercial_rates && c.commercial_rates.length > 0 && (
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {c.commercial_rates.map((r) => (
            <Card key={`${r.currency}-${r.payout ?? "VES"}`}>
              <CardHeader>
                <CardDescription>APRADA · 1 {r.currency} =</CardDescription>
                <CardTitle className="tabular text-3xl" data-testid={r.payout === "USDT" ? `public-rate-${r.currency}-USDT` : `public-rate-${r.currency}`}>{fmtRate(r.rate)} <span className="text-base font-normal text-muted-foreground">{r.payout === "USDT" ? "USDT" : "Bs."}</span></CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">Vigente desde {fmtDateTime(r.since)}</CardContent>
            </Card>
          ))}
        </div>
      )}

      {c.indicators && c.indicators.length > 0 && (
        <Card className="mt-6">
          <CardHeader><CardTitle className="text-base">Referencias del mercado</CardTitle><CardDescription>Cada valor con su fuente y la hora del dato.</CardDescription></CardHeader>
          <CardContent>
            <ul className="divide-y">
              {c.indicators.map((i) => (
                <li key={i.code} className="flex items-baseline justify-between gap-4 py-2 text-sm">
                  <span>{i.name} <span className="text-muted-foreground">({i.base}/{i.quote})</span></span>
                  <span className="text-right"><span className="tabular font-medium">{fmtRate(i.value)}</span><span className="block text-xs text-muted-foreground">{fmtDateTime(i.observed_at)}</span></span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      {c.note && <p className="mt-6 text-sm">{c.note}</p>}
      <p className="mt-8 text-xs text-muted-foreground">
        Información orientativa. El importe que recibe el beneficiario es el de la cotización que confirmas en la plataforma
        antes de enviar, válida durante 10 minutos. Las referencias de terceros se muestran solo como información.
      </p>
      <Button asChild className="mt-6"><Link href="/">Calcular un envío</Link></Button>
    </div>
  );
}
