import { NavLink } from "./nav-link";
import type { AdminNavItem } from "@/modules/access/navigation";

export function AdminMobileNav({ items }: { items: AdminNavItem[] }) {
  return (
    <nav className="flex gap-1 overflow-x-auto border-b bg-white px-4 lg:hidden" aria-label="Back Office">
      {items.map((item) => (
        <NavLink
          key={item.href}
          href={item.href}
          exact={item.href === "/admin"}
          className="shrink-0 border-b-2 border-transparent px-2.5 py-3 text-sm text-muted-foreground"
          activeClassName="border-navy-900 text-navy-950 font-medium"
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}
