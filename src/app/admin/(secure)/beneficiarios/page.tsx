import { ModulePlaceholder } from "@/components/admin/module-placeholder";
import { requireStaff } from "@/modules/access/guards";

export const metadata = { title: "Beneficiarios" };
export default async function Page() {
  await requireStaff("beneficiaries.read");
  return (
    <ModulePlaceholder
      title="Beneficiarios"
      description="Verificación de cuentas venezolanas y control de cambios."
      phase={4}
      ready={["Cuentas versionadas: un cambio crea una versión nueva", "Datos bancarios inmutables y cifrados", "Las órdenes apuntan a la versión exacta usada", "Catálogo de 22 bancos venezolanos"]}
    />
  );
}
