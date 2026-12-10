import { ModulePlaceholder } from "@/components/admin/module-placeholder";
import { requireStaff } from "@/modules/access/guards";

export const metadata = { title: "Operaciones" };
export default async function Page() {
  await requireStaff("orders.read");
  return (
    <ModulePlaceholder
      title="Operaciones"
      description="Gestión manual del ciclo completo de cada remesa."
      phase={3}
      ready={[
        "16 estados con matriz de transiciones validada por la BD",
        "Historial de estados inmutable con autor",
        "Condiciones económicas congeladas por orden",
        "Una cotización solo puede generar una orden",
        "Comprobantes en almacenamiento privado (10 MB, JPG/PNG/WebP/PDF)",
      ]}
    />
  );
}
