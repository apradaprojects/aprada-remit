import { ModulePlaceholder } from "@/components/admin/module-placeholder";
import { requireStaff } from "@/modules/access/guards";

export const metadata = { title: "Informe diario" };
export default async function Page() {
  await requireStaff("reports.read");
  return (
    <ModulePlaceholder
      title="Informe diario de divisas"
      description="Generación a las 08:00 Europe/Madrid, PDF, envío por correo e historial."
      phase={5}
      ready={["Un informe por fecha local (idempotente)", "Bucket privado para PDF", "Tasa propuesta sin activación automática"]}
    />
  );
}
