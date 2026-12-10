import { ModulePlaceholder } from "@/components/admin/module-placeholder";
import { requireStaff } from "@/modules/access/guards";

export const metadata = { title: "Tesorería" };
export default async function Page() {
  await requireStaff("treasury.read");
  return (
    <ModulePlaceholder
      title="Treasury"
      description="Cuentas EUR, USD y VES, movimientos, reservas y conciliación supervisada."
      phase={4}
      ready={["Saldos calculados: actual, reservado y disponible", "Reserva de bolívares con bloqueo de concurrencia", "Sin saldo negativo salvo autorización especial", "Movimientos inmutables con reversos"]}
    />
  );
}
