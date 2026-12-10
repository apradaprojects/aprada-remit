import { ModulePlaceholder } from "@/components/admin/module-placeholder";
import { requireStaff } from "@/modules/access/guards";

export const metadata = { title: "Contabilidad" };
export default async function Page() {
  await requireStaff("ledger.read");
  return (
    <ModulePlaceholder
      title="Contabilidad y rentabilidad"
      description="Libro mayor de partida doble y resultado por operación."
      phase={4}
      ready={["Plan de cuentas por moneda (activo, pasivo, ingresos, costes)", "Asientos cuadrados obligatoriamente", "Libro inmutable: correcciones por contrapartida", "Fondos de clientes separados de ingresos"]}
    />
  );
}
