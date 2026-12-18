"use client";

import {
  Activity, ArrowLeftRight, BookOpen, Contact, Eye, FileText, Landmark, LayoutDashboard, MessageCircle, Percent, Radar,
  ScrollText, Share2, ShieldAlert, ShieldCheck, TriangleAlert, Users, type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { NavLink } from "./nav-link";
import type { AdminNavItem } from "@/modules/access/navigation";
import { NAV_GROUP_LABELS } from "@/modules/access/navigation";

const ICONS: Record<string, LucideIcon> = {
  Activity, ArrowLeftRight, BookOpen, Contact, Eye, FileText, Landmark, LayoutDashboard, MessageCircle, Percent, Radar,
  ScrollText, Share2, ShieldAlert, ShieldCheck, TriangleAlert, Users,
};

export function AdminSidebar({ items }: { items: AdminNavItem[] }) {
  const groups = (Object.keys(NAV_GROUP_LABELS) as AdminNavItem["group"][])
    .map((g) => ({ g, items: items.filter((i) => i.group === g) }))
    .filter((x) => x.items.length > 0);

  return (
    <aside className="hidden w-64 shrink-0 flex-col bg-sidebar text-sidebar-foreground lg:flex">
      <div className="flex h-16 items-center border-b border-sidebar-border px-5">
        <Logo inverted />
      </div>
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Back Office">
        {groups.map(({ g, items }) => (
          <div key={g}>
            <p className="px-2 pb-2 text-[11px] font-medium tracking-wider text-white/40 uppercase">{NAV_GROUP_LABELS[g]}</p>
            <ul className="space-y-0.5">
              {items.map((item) => {
                const Icon = ICONS[item.icon] ?? LayoutDashboard;
                return (
                  <li key={item.href}>
                    <NavLink
                      href={item.href}
                      exact={item.href === "/admin"}
                      className="flex items-center gap-3 rounded-md px-2 py-2 text-sm text-white/70 transition-colors hover:bg-sidebar-accent hover:text-white"
                      activeClassName="bg-sidebar-accent text-white"
                    >
                      <Icon className="size-4" />
                      <span className="flex-1">{item.label}</span>
                      {item.phase > 1 && <span className="text-[10px] text-white/30">F{item.phase}</span>}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <p className="border-t border-sidebar-border px-5 py-3 text-[11px] text-white/40">Entorno DEMO · sin dinero real</p>
    </aside>
  );
}
