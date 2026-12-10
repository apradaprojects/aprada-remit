import { ModulePlaceholder } from "@/components/admin/module-placeholder";
import { requireStaff } from "@/modules/access/guards";

export const metadata = { title: "Incidencias" };
export default async function Page() {
  await requireStaff("incidents.read");
  return (
    <ModulePlaceholder
      title="Incidencias"
      description="Seguimiento de incidencias por operación, severidad y responsable."
      phase={4}
      ready={["Severidad, categoría y estado", "Resolución obligatoria para cerrar", "Auditoría de cada cambio"]}
    />
  );
}
