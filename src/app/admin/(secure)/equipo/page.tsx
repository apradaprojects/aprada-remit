import { Check, Minus } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { ROLE_LABELS, type RoleCode } from "@/modules/access/permissions";
import { AssignRoleForm } from "./assign-role-form";
import { revokeRoleAction } from "./actions";

export const metadata = { title: "Equipo y roles" };

export default async function StaffPage() {
  const access = await requireStaff("staff.read");
  const canManage = access.permissions.includes("staff.manage");
  const supabase = await createClient();

  const [{ data: assignments }, { data: roles }, { data: perms }, { data: matrix }] = await Promise.all([
    supabase
      .from("staff_role_assignments")
      .select("id, user_id, granted_at, admin_roles(code), users!staff_role_assignments_user_id_fkey(email, status)")
      .is("revoked_at", null)
      .order("granted_at"),
    supabase.from("admin_roles").select("id, code, name").order("id"),
    supabase.from("admin_permissions").select("id, code, module, description").order("id"),
    supabase.from("admin_role_permissions").select("role_id, permission_id"),
  ]);

  const has = new Set((matrix ?? []).map((m) => `${m.role_id}:${m.permission_id}`));

  return (
    <>
      <PageHeader title="Equipo y roles" description="Personal con acceso al Back Office. Todo acceso exige verificación en dos pasos." />
      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Usuario</TableHead>
                <TableHead>Rol</TableHead>
                <TableHead>Desde</TableHead>
                {canManage && <TableHead className="text-right">Acción</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {(assignments ?? []).map((a) => {
                const role = (a.admin_roles as unknown as { code: RoleCode }).code;
                const u = a.users as unknown as { email: string; status: string };
                return (
                  <TableRow key={a.id}>
                    <TableCell className="font-medium">{u.email}</TableCell>
                    <TableCell><Badge variant="secondary">{ROLE_LABELS[role] ?? role}</Badge></TableCell>
                    <TableCell className="text-muted-foreground">{new Date(a.granted_at).toLocaleDateString("es-ES")}</TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <form action={revokeRoleAction}>
                          <input type="hidden" name="userId" value={a.user_id} />
                          <input type="hidden" name="role" value={role} />
                          <Button size="sm" variant="ghost" className="text-destructive" disabled={a.user_id === access.userId}>
                            Revocar
                          </Button>
                        </form>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
        {canManage && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Asignar rol</CardTitle>
              <CardDescription>Solo el superadministrador puede asignar o revocar roles.</CardDescription>
            </CardHeader>
            <CardContent><AssignRoleForm /></CardContent>
          </Card>
        )}
      </div>

      <h2 className="mt-10 mb-3 text-lg font-semibold text-navy-950">Matriz de permisos</h2>
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Permiso</TableHead>
              {(roles ?? []).map((r) => <TableHead key={r.id} className="text-center">{r.name}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {(perms ?? []).map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <span className="font-mono text-xs">{p.code}</span>
                  <span className="ml-2 text-xs text-muted-foreground">{p.description}</span>
                </TableCell>
                {(roles ?? []).map((r) => (
                  <TableCell key={r.id} className="text-center">
                    {has.has(`${r.id}:${p.id}`) ? (
                      <Check className="mx-auto size-4 text-success" aria-label="Sí" />
                    ) : (
                      <Minus className="mx-auto size-4 text-muted-foreground/40" aria-label="No" />
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
