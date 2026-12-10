import { ModulePlaceholder } from "@/components/admin/module-placeholder";
import { requireStaff } from "@/modules/access/guards";

export const metadata = { title: "Clientes" };
export default async function Page() {
  await requireStaff("clients.read");
  return (
    <ModulePlaceholder
      title="Clientes"
      description="Fichas de cliente, verificación de identidad y estado de cuenta."
      phase={4}
      ready={["Perfiles con documentos cifrados (AES-256-GCM)", "Verificaciones KYC agnósticas del proveedor", "Cuentas que se cierran, nunca se borran"]}
    />
  );
}
