import Link from "next/link";
import { Bell, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { formatMadrid } from "@/lib/time";
import { requireUser } from "@/modules/access/guards";
import { cn } from "@/lib/utils";
import { markNotificationsReadAction } from "../operaciones/actions";

export const metadata = { title: "Notificaciones" };

export default async function NotificationsPage() {
  const user = await requireUser("/cuenta/notificaciones");
  const supabase = await createClient();
  const { data: items } = await supabase
    .from("notifications")
    .select("id, title, body, order_id, read_at, created_at")
    .eq("user_id", user.id)
    .eq("channel", "in_app")
    .order("created_at", { ascending: false })
    .limit(100);
  const unread = (items ?? []).filter((n) => !n.read_at).length;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-navy-950">Notificaciones</h1>
          <p className="text-sm text-muted-foreground">{unread ? `${unread} sin leer` : "Estás al día."}</p>
        </div>
        {unread > 0 && (
          <form action={markNotificationsReadAction}>
            <Button type="submit" variant="outline"><CheckCheck />Marcar todas como leídas</Button>
          </form>
        )}
      </div>
      {(items ?? []).length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No tienes notificaciones.</CardContent></Card>
      ) : (
        <ul className="space-y-2" data-testid="notifications-list">
          {items!.map((n) => (
            <li key={n.id} className={cn("flex gap-3 rounded-xl border bg-white p-4", !n.read_at && "border-navy-300 bg-navy-50/40")}>
              <Bell className={cn("mt-0.5 size-4 shrink-0", n.read_at ? "text-muted-foreground" : "text-navy-800")} />
              <div className="min-w-0 flex-1">
                <p className={cn("text-sm", !n.read_at && "font-semibold")}>{n.title}</p>
                {n.body && <p className="text-sm text-muted-foreground">{n.body}</p>}
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span className="tabular">{formatMadrid(n.created_at)}</span>
                  {n.order_id && <Link href={`/cuenta/operaciones/${n.order_id}`} className="text-navy-800 hover:underline">Ver operación</Link>}
                  {!n.read_at && (
                    <form action={markNotificationsReadAction}>
                      <input type="hidden" name="id" value={n.id} />
                      <button type="submit" className="cursor-pointer hover:underline">Marcar como leída</button>
                    </form>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
