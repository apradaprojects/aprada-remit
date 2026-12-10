import { LogOut } from "lucide-react";
import { AdminSidebar } from "@/components/layout/admin-sidebar";
import { AdminMobileNav } from "@/components/layout/admin-mobile-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ADMIN_NAV } from "@/modules/access/navigation";
import { ROLE_LABELS } from "@/modules/access/permissions";
import { getCurrentUser, requireStaff } from "@/modules/access/guards";

export const metadata = { title: { default: "Back Office", template: "%s · Back Office" } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const access = await requireStaff();
  const user = await getCurrentUser();
  const items = ADMIN_NAV.filter((i) => access.permissions.includes(i.permission));

  return (
    <div className="flex min-h-0 flex-1 bg-navy-50/50">
      <AdminSidebar items={items} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between gap-4 border-b bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-sm font-medium text-navy-950 lg:hidden">APRADA REMIT</span>
            {access.roles.map((r) => (
              <Badge key={r} variant="secondary" className="hidden sm:inline-flex">{ROLE_LABELS[r] ?? r}</Badge>
            ))}
            <Badge variant="success" className="hidden sm:inline-flex">MFA</Badge>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden truncate text-sm text-muted-foreground md:block">{user?.email}</span>
            <form action="/auth/logout" method="post">
              <Button variant="ghost" size="sm" type="submit"><LogOut />Salir</Button>
            </form>
          </div>
        </header>
        <AdminMobileNav items={items} />
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
