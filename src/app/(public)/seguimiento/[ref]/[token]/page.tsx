import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { OrderTimeline, UpcomingSteps } from "@/components/orders/timeline";
import { ipFrom } from "@/lib/client-ip";
import { isDemo } from "@/lib/env";
import { formatMoney } from "@/lib/money";
import { formatMadrid } from "@/lib/time";
import { LIMITS, rateLimit } from "@/lib/rate-limit-server";
import { createSystemClient } from "@/lib/supabase/admin";
import { verifyTrackingToken } from "@/modules/express/server";
import { HAPPY_PATH, statusBadge, type OrderStatus } from "@/modules/orders/status";

/**
 * Seguimiento de una operación sin iniciar sesión (pensado para el envío exprés).
 * El enlace lleva la referencia y un HMAC del id de la orden: no se puede adivinar ni
 * se guarda en la base de datos. Muestra lo mínimo: estado, importe a recibir, iniciales
 * del beneficiario e historial de estados (sin motivos internos ni datos bancarios).
 * Cualquier fallo (referencia, token, límite de peticiones) responde igual: 404.
 */
type Tracked = {
  reference: string;
  status: OrderStatus;
  receive_amount: string;
  payout_currency: "VES" | "USDT";
  created_at: string;
  initials: string;
  history: { id: string; from_status: string | null; to_status: string; reason: null; created_at: string }[];
};

const load = cache(async (ref: string, token: string): Promise<Tracked | null> => {
  if (!/^(AR|YU)-\d{6}-[0-9A-F]{6}$/.test(ref) || !/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
  const ip = ipFrom(await headers());
  if (!(await rateLimit("tracking", ip, ...LIMITS.tracking)).allowed) return null;
  const db = createSystemClient();
  const { data: o } = await db
    .from("remittance_orders")
    .select("id, reference, status, receive_amount, payout_currency, created_at, beneficiary_snapshot")
    .eq("reference", ref)
    .maybeSingle();
  if (!o || !verifyTrackingToken(o.id, token)) return null;
  const { data: history } = await db
    .from("order_status_history")
    .select("id, from_status, to_status, created_at")
    .eq("order_id", o.id)
    .order("created_at")
    .order("id");
  const snap = o.beneficiary_snapshot as { first_name?: string; last_name?: string };
  const initials = `${(snap.first_name ?? "").charAt(0)}. ${(snap.last_name ?? "").charAt(0)}.`.toUpperCase();
  return {
    reference: o.reference,
    status: o.status as OrderStatus,
    receive_amount: String(o.receive_amount),
    payout_currency: o.payout_currency as "VES" | "USDT",
    created_at: o.created_at,
    initials,
    history: (history ?? []).map((h) => ({ ...h, reason: null })),
  };
});

export const metadata: Metadata = {
  title: "Seguimiento de envío",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function TrackingPage({ params }: { params: Promise<{ ref: string; token: string }> }) {
  const { ref, token } = await params;
  const t = await load(ref, token);
  if (!t) notFound();
  const badge = statusBadge(t.status);
  const idx = HAPPY_PATH.indexOf(t.status);
  const upcoming = idx >= 0 ? HAPPY_PATH.slice(idx + 1) : [];
  return (
    <div className="mx-auto max-w-xl px-4 py-10 sm:py-16" data-testid="tracking">
      {isDemo && <p className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">Entorno de demostración: no se realizan operaciones reales.</p>}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardDescription>Envío {t.reference}</CardDescription>
              <CardTitle className="mt-1 text-3xl tabular">{formatMoney(t.receive_amount, t.payout_currency)}</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">para {t.initials} · creado {formatMadrid(t.created_at, { dateStyle: "short", timeStyle: "short" })}</p>
            </div>
            <Badge variant={badge.variant} data-testid="tracking-status">{badge.label}</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <OrderTimeline history={t.history} showReasons={false} />
          <UpcomingSteps steps={upcoming} />
          <p className="mt-6 text-xs text-muted-foreground">
            Este enlace es personal: quien lo tenga puede ver el estado del envío, pero no datos bancarios ni personales.
            Para cualquier duda, entra en tu cuenta o escríbenos indicando la referencia.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
