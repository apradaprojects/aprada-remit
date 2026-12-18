import type { Permission } from "./permissions";

export interface AdminNavItem {
  href: string;
  label: string;
  icon: string; // nombre de icono lucide (resuelto en el componente cliente)
  permission: Permission;
  phase: number; // fase en la que el módulo queda operativo
  group: "general" | "operaciones" | "finanzas" | "control";
}

export const ADMIN_NAV: AdminNavItem[] = [
  { href: "/admin", label: "Dashboard", icon: "LayoutDashboard", permission: "dashboard.read", phase: 4, group: "general" },
  { href: "/admin/operaciones", label: "Operaciones", icon: "ArrowLeftRight", permission: "orders.read", phase: 3, group: "operaciones" },
  { href: "/admin/clientes", label: "Clientes", icon: "Users", permission: "clients.read", phase: 2, group: "operaciones" },
  { href: "/admin/vista-cliente", label: "Vista del cliente", icon: "Eye", permission: "clients.read", phase: 7, group: "operaciones" },
  { href: "/admin/beneficiarios", label: "Beneficiarios", icon: "Contact", permission: "beneficiaries.read", phase: 2, group: "operaciones" },
  { href: "/admin/whatsapp", label: "WhatsApp", icon: "MessageCircle", permission: "clients.read", phase: 7, group: "operaciones" },
  { href: "/admin/incidencias", label: "Incidencias", icon: "TriangleAlert", permission: "incidents.read", phase: 4, group: "operaciones" },
  { href: "/admin/fx", label: "FX Control", icon: "Activity", permission: "fx.read", phase: 5, group: "finanzas" },
  { href: "/admin/radar", label: "Radar P2P", icon: "Radar", permission: "radar.read", phase: 5, group: "finanzas" },
  { href: "/admin/tasas", label: "Tasas YUYO", icon: "Percent", permission: "rates.read", phase: 2, group: "finanzas" },
  { href: "/admin/tesoreria", label: "Tesorería", icon: "Landmark", permission: "treasury.read", phase: 4, group: "finanzas" },
  { href: "/admin/contabilidad", label: "Contabilidad", icon: "BookOpen", permission: "ledger.read", phase: 4, group: "finanzas" },
  { href: "/admin/informes", label: "Informe diario", icon: "FileText", permission: "reports.read", phase: 5, group: "finanzas" },
  { href: "/admin/publicaciones", label: "Public Rate Sharing", icon: "Share2", permission: "publications.read", phase: 5, group: "finanzas" },
  { href: "/admin/riesgo", label: "Alertas de riesgo", icon: "ShieldAlert", permission: "risk.read", phase: 6, group: "control" },
  { href: "/admin/equipo", label: "Equipo y roles", icon: "ShieldCheck", permission: "staff.read", phase: 1, group: "control" },
  { href: "/admin/auditoria", label: "Auditoría", icon: "ScrollText", permission: "audit.read", phase: 1, group: "control" },
];

export const NAV_GROUP_LABELS: Record<AdminNavItem["group"], string> = {
  general: "General",
  operaciones: "Operaciones",
  finanzas: "Finanzas",
  control: "Control",
};
