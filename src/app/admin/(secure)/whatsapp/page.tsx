import Link from "next/link";
import { CheckCircle2, CircleDashed, MessageCircle, UserRound } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid, serverNowMs } from "@/lib/time";
import { cn } from "@/lib/utils";
import { requireStaff } from "@/modules/access/guards";
import { can } from "@/modules/access/permissions";
import { cloudConfig } from "@/modules/whatsapp/cloud-api";
import { closeHandoffAction } from "./actions";
import { AgentReplyForm } from "./reply-form";

export const metadata = { title: "WhatsApp" };

const ENV_STEPS = [
  ["WHATSAPP_ACCESS_TOKEN", "Token permanente de un usuario del sistema (Meta Business)"],
  ["WHATSAPP_PHONE_NUMBER_ID", "Id del número de teléfono de WhatsApp Business"],
  ["WHATSAPP_APP_SECRET", "Secreto de la app de Meta (firma del webhook)"],
  ["WHATSAPP_VERIFY_TOKEN", "Texto aleatorio que se pone también en Meta al registrar el webhook"],
  ["WHATSAPP_STATUS_TEMPLATE", "Plantilla aprobada para avisos fuera de la ventana de 24 h (opcional)"],
  ["WHATSAPP_BUSINESS_NUMBER", "Número público de YUYO, para el botón «Abrir WhatsApp» (opcional)"],
] as const;

export default async function WhatsappAdminPage() {
  const access = await requireStaff("clients.read");
  const canReply = can(access, "clients.manage");
  const supabase = await createClient();
  const since = new Date(serverNowMs() - 24 * 3600 * 1000).toISOString();
  const [{ count: linked }, { count: last24 }, { data: handoffs }, { data: recent }] = await Promise.all([
    supabase.from("whatsapp_links").select("user_id", { count: "exact", head: true }),
    supabase.from("whatsapp_messages").select("id", { count: "exact", head: true }).gte("created_at", since),
    supabase.from("whatsapp_handoffs").select("id, phone_hash, phone_last4, user_id, reason, transport, created_at").eq("status", "open").order("created_at"),
    supabase.from("whatsapp_messages").select("id, phone_hash, phone_last4, user_id, direction, transport, kind, body, delivery, error, created_at").order("id", { ascending: false }).limit(40),
  ]);

  const hashes = (handoffs ?? []).map((h) => h.phone_hash);
  const { data: threadMsgs } = hashes.length
    ? await supabase.from("whatsapp_messages").select("id, phone_hash, direction, body, created_at").in("phone_hash", hashes).order("id", { ascending: false }).limit(200)
    : { data: [] as { id: number; phone_hash: string; direction: string; body: string; created_at: string }[] };
  const userIds = [...new Set([...(handoffs ?? []), ...(recent ?? [])].map((r) => r.user_id).filter((x): x is string => Boolean(x)))];
  const { data: profiles } = userIds.length
    ? await supabase.from("user_profiles").select("user_id, first_name, last_name").in("user_id", userIds)
    : { data: [] as { user_id: string; first_name: string; last_name: string }[] };
  const nameOf = (id: string | null) => {
    const p = profiles?.find((x) => x.user_id === id);
    return p ? `${p.first_name} ${p.last_name}` : "Sin cuenta vinculada";
  };
  const cfg = cloudConfig();
  const envOk = (k: string) => Boolean(process.env[k]?.trim());

  return (
    <>
      <PageHeader
        title="WhatsApp"
        description="Asistente de YUYO por WhatsApp: conversaciones, paso a una persona del equipo y configuración del canal."
        actions={
          cfg ? <Badge variant="success" data-testid="wa-mode">WhatsApp Cloud API conectada</Badge>
              : <Badge variant="warning" data-testid="wa-mode">Modo simulador (demo)</Badge>
        }
      />

      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <Card><CardHeader><CardDescription>Números vinculados</CardDescription><CardTitle className="text-3xl tabular">{linked ?? 0}</CardTitle></CardHeader></Card>
        <Card><CardHeader><CardDescription>Mensajes últimas 24 h</CardDescription><CardTitle className="text-3xl tabular">{last24 ?? 0}</CardTitle></CardHeader></Card>
        <Card><CardHeader><CardDescription>Esperando a una persona</CardDescription><CardTitle className={cn("text-3xl tabular", (handoffs?.length ?? 0) > 0 && "text-warning")}>{handoffs?.length ?? 0}</CardTitle></CardHeader></Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
        <div className="space-y-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><UserRound className="size-5" />Conversaciones con el equipo</h2>
          {(handoffs ?? []).length === 0 && (
            <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">Nadie está esperando. Cuando un cliente escribe «AGENTE», su conversación aparece aquí.</CardContent></Card>
          )}
          {(handoffs ?? []).map((h) => {
            // Desde que pidió una persona (más los 2 mensajes anteriores como contexto), el último abajo
            const all = (threadMsgs ?? []).filter((m) => m.phone_hash === h.phone_hash);
            const cut = all.findIndex((m) => m.created_at < h.created_at);
            const msgs = (cut === -1 ? all : all.slice(0, cut + 2)).slice(0, 30);
            return (
              <Card key={h.id} data-testid="handoff">
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{nameOf(h.user_id)}</CardTitle>
                      <CardDescription>
                        {h.transport === "simulator" ? "Simulador" : `WhatsApp ···${h.phone_last4}`} · desde {formatMadrid(h.created_at)}
                        {h.user_id && <> · <Link className="underline" href={`/admin/clientes/${h.user_id}`}>Ficha del cliente</Link></>}
                      </CardDescription>
                    </div>
                    {canReply && (
                      <form action={closeHandoffAction}>
                        <input type="hidden" name="handoffId" value={h.id} />
                        <Button type="submit" variant="outline" size="sm">Cerrar y devolver al asistente</Button>
                      </form>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex max-h-72 flex-col-reverse gap-1.5 overflow-y-auto rounded-lg bg-muted/50 p-3">
                    {msgs.map((m) => (
                      <div key={m.id} className={cn("flex", m.direction === "in" ? "justify-start" : "justify-end")}>
                        <p className={cn("max-w-[85%] whitespace-pre-line rounded-lg px-3 py-1.5 text-sm", m.direction === "in" ? "bg-white" : "bg-navy-100")}>
                          {m.body.replace(/\*([^*\n]+)\*/g, "$1")}
                          <span className="ml-2 text-[10px] text-muted-foreground">{formatMadrid(m.created_at, { timeStyle: "short" })}</span>
                        </p>
                      </div>
                    ))}
                  </div>
                  {canReply ? <AgentReplyForm handoffId={h.id} /> : <p className="text-xs text-muted-foreground">Necesitas el permiso de gestión de clientes para responder.</p>}
                </CardContent>
              </Card>
            );
          })}

          <h2 className="flex items-center gap-2 pt-2 text-lg font-semibold"><MessageCircle className="size-5" />Últimos mensajes</h2>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow><TableHead className="pl-6">Hora</TableHead><TableHead>Cliente</TableHead><TableHead>Mensaje</TableHead><TableHead className="pr-6">Entrega</TableHead></TableRow>
              </TableHeader>
              <TableBody data-testid="wa-recent">
                {(recent ?? []).length === 0 && <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">Sin mensajes todavía.</TableCell></TableRow>}
                {(recent ?? []).map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="pl-6 text-xs tabular whitespace-nowrap">{formatMadrid(m.created_at)}</TableCell>
                    <TableCell className="text-sm">
                      {nameOf(m.user_id)}
                      <p className="text-xs text-muted-foreground">{m.transport === "simulator" ? "Simulador" : `···${m.phone_last4}`}</p>
                    </TableCell>
                    <TableCell className="max-w-md text-sm">
                      <Badge variant={m.direction === "in" ? "outline" : m.kind === "notification" ? "success" : "muted"} className="mr-2">
                        {m.direction === "in" ? "Cliente" : m.kind === "notification" ? "Aviso" : "YUYO"}
                      </Badge>
                      <span className="line-clamp-2">{m.body.replace(/\*([^*\n]+)\*/g, "$1")}</span>
                    </TableCell>
                    <TableCell className="pr-6 text-xs">
                      {m.delivery === "ok" ? <span className="text-success">OK</span> : <span className="text-destructive" title={m.error ?? ""}>{m.delivery === "failed" ? "Error" : "No enviado"}</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Activar WhatsApp real</CardTitle>
              <CardDescription>
                Requiere una cuenta de WhatsApp Business Platform a nombre de la sociedad, verificada por Meta. Después se añaden estas variables en Vercel y se registra el webhook.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <ul className="space-y-2">
                {ENV_STEPS.map(([k, d]) => (
                  <li key={k} className="flex gap-2">
                    {envOk(k) ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                    <span><code className="text-xs">{k}</code><br /><span className="text-xs text-muted-foreground">{d}</span></span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                URL del webhook en Meta: <code>/api/whatsapp/webhook</code> (campo «messages»). Guía completa en docs/19-WHATSAPP.md.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Qué puede hacer el cliente</CardTitle></CardHeader>
            <CardContent className="space-y-1.5 text-sm text-muted-foreground">
              <p>• Ver la tasa del día (también sin cuenta).</p>
              <p>• Enviar a beneficiarios ya guardados: «ENVIAR 100 €», elige beneficiario, confirma y recibe las instrucciones de pago.</p>
              <p>• Consultar sus operaciones o una referencia YU-….</p>
              <p>• Recibir avisos de cada cambio de estado.</p>
              <p>• Pedir una persona («AGENTE»): la conversación aparece aquí.</p>
              <p className="pt-1">No puede: crear o cambiar beneficiarios, verificar su identidad ni cambiar su perfil (solo en la web).</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
