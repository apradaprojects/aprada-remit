import Link from "next/link";
import { redirect } from "next/navigation";
import { Bell, Home, ListOrdered, LogOut, MessageCircle, Send, User, Users, Zap } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { NavLink } from "@/components/layout/nav-link";
import { LocaleSwitcher } from "@/components/layout/locale-switcher";
import { Button } from "@/components/ui/button";
import { getDictionary } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { getAccess, requireUser } from "@/modules/access/guards";

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser("/cuenta");
  const access = await getAccess();
  if (access?.isStaff) redirect("/admin"); // el personal no opera como cliente con la misma cuenta
  const { locale, t } = await getDictionary();
  const supabase = await createClient();
  const { data: me } = await supabase.from("users").select("is_express").eq("id", user.id).single();
  const { count: unread } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("channel", "in_app")
    .is("read_at", null);

  const items = [
    ...(me?.is_express ? [{ href: "/cuenta/expres", label: "Envío exprés", icon: Zap, exact: false }] : []),
    ...(me?.is_express ? [] : [{ href: "/cuenta", label: t.account.overview, icon: Home, exact: true }]),
    { href: "/cuenta/enviar", label: t.account.newTransfer, icon: Send },
    { href: "/cuenta/operaciones", label: t.account.operations, icon: ListOrdered },
    { href: "/cuenta/beneficiarios", label: t.account.beneficiaries, icon: Users },
    { href: "/cuenta/notificaciones", label: t.account.notifications, icon: Bell },
    ...(me?.is_express ? [] : [{ href: "/cuenta/whatsapp", label: "WhatsApp", icon: MessageCircle, exact: false }]),
    { href: "/cuenta/perfil", label: t.account.profile, icon: User },
  ];

  return (
    <div className="theme-remit flex flex-1 flex-col bg-[var(--yuyo-white)]">
      <header className="bg-navy-900 text-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:h-[72px] sm:px-6">
          <Link href="/" aria-label="YUYO"><Logo inverted /></Link>
          <div className="flex items-center gap-2">
            <LocaleSwitcher locale={locale} tone="dark" />
            <form action="/auth/logout" method="post">
              <Button variant="ghost" size="sm" type="submit" className="text-white hover:bg-white/10 hover:text-white"><LogOut />{t.nav.logout}</Button>
            </form>
          </div>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1.5 overflow-x-auto px-4 pb-4 sm:px-6" aria-label={t.account.title}>
          {items.map(({ href, label, icon: Icon, exact }) => (
            <NavLink
              key={href}
              href={href}
              exact={exact}
              className="flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white"
              activeClassName="bg-white text-navy-900 hover:bg-white hover:text-navy-900 shadow-sm"
            >
              <Icon className="size-4" />
              {label}
              {href === "/cuenta/notificaciones" && (unread ?? 0) > 0 && (
                <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-white tabular" data-testid="unread-count">
                  {unread}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-2 pb-10 sm:px-6">{children}</main>
    </div>
  );
}
