import { ModulePlaceholder } from "@/components/admin/module-placeholder";
import { requireStaff } from "@/modules/access/guards";

export const metadata = { title: "Tasas APRADA" };
export default async function Page() {
  await requireStaff("rates.read");
  return (
    <ModulePlaceholder
      title="Tasas comerciales APRADA"
      description="Tasas por moneda, márgenes, comisiones, programación e historial. Nunca se activan solas."
      phase={2}
      ready={["Una sola tasa activa por moneda (índice único)", "Tasas publicadas inmutables", "Esquemas de comisión fijo + % con mínimos y máximos", "Autor y fecha de activación obligatorios"]}
    />
  );
}
