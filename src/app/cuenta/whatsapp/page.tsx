import { BellRing, Link2Off, MessageCircle, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isDemo } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid } from "@/lib/time";
import { requireUser } from "@/modules/access/guards";
import { cloudConfig } from "@/modules/whatsapp/cloud-api";
import { simulatorMessages } from "@/modules/whatsapp/server";
import { setNotificationsAction, unlinkAction } from "./actions";
import { LinkCodePanel } from "./link-code";
import { WhatsappSimulator } from "./simulator";

export const metadata = { title: "WhatsApp" };

export default async function WhatsappPage() {
  const user = await requireUser("/cuenta/whatsapp");
  const supabase = await createClient();
  const { data: link } = await supabase
    .from("whatsapp_links")
    .select("phone_last4, is_simulator, notify_status, linked_at, last_inbound_at")
    .eq("user_id", user.id)
    .maybeSingle();
  const cfg = cloudConfig();
  const simulator = isDemo || !cfg;
  const initial = simulator ? await simulatorMessages(user.id) : [];

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-navy-950">YUYO en WhatsApp</h1>
        <p className="text-sm text-muted-foreground">
          Consulta la tasa, envía dinero a tus beneficiarios guardados y sigue tus operaciones desde un chat.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_400px]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2"><MessageCircle className="size-5" />Tu número</CardTitle>
                {link ? (
                  <Badge variant="success" data-testid="wa-linked">Vinculado</Badge>
                ) : (
                  <Badge variant="secondary" data-testid="wa-unlinked">Sin vincular</Badge>
                )}
              </div>
              <CardDescription>
                {link
                  ? `${link.is_simulator ? "Móvil del simulador" : `Número acabado en ${link.phone_last4}`} · vinculado el ${formatMadrid(link.linked_at)}`
                  : "Vincula tu WhatsApp con un código de un solo uso. Así comprobamos que el número es tuyo."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {link ? (
                <div className="flex flex-wrap items-center gap-3">
                  <form action={setNotificationsAction} className="flex items-center gap-2">
                    <input type="hidden" name="enabled" value={link.notify_status ? "off" : "on"} />
                    <Button type="submit" variant="outline" size="sm">
                      <BellRing />{link.notify_status ? "Desactivar avisos" : "Activar avisos"}
                    </Button>
                  </form>
                  <span className="text-sm text-muted-foreground">
                    Avisos de estado por WhatsApp: <strong>{link.notify_status ? "activados" : "desactivados"}</strong>
                  </span>
                  <form action={unlinkAction} className="ml-auto">
                    <Button type="submit" variant="ghost" size="sm" className="text-destructive"><Link2Off />Desvincular</Button>
                  </form>
                </div>
              ) : (
                <LinkCodePanel businessNumber={cfg?.businessNumber ?? null} simulator={simulator} />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5" />Seguridad</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <p>• Por WhatsApp solo puedes enviar a beneficiarios que ya guardaste aquí. Añadir o cambiar cuentas de cobro se hace siempre en la web.</p>
              <p>• Cada envío usa las mismas comprobaciones que la web: identidad verificada, límites y revisión de riesgo.</p>
              <p>• YUYO nunca te pedirá contraseñas, códigos de acceso ni datos de tarjeta por WhatsApp.</p>
              <p>• Si cambias de móvil o pierdes el teléfono, pulsa <strong>Desvincular</strong>.</p>
            </CardContent>
          </Card>
        </div>

        {simulator && <WhatsappSimulator initial={initial} />}
      </div>
    </div>
  );
}
