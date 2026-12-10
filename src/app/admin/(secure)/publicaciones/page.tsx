import { ModulePlaceholder } from "@/components/admin/module-placeholder";
import { requireStaff } from "@/modules/access/guards";

export const metadata = { title: "Public Rate Sharing" };
export default async function Page() {
  await requireStaff("publications.read");
  return (
    <ModulePlaceholder
      title="Public Rate Sharing"
      description="Publicaciones aprobadas con enlace público, caducidad y visitas."
      phase={5}
      ready={["Lista blanca de campos publicables (nunca margen ni datos personales)", "Aprobación con autor y fecha", "Publicación aprobada inmutable", "Visitas con IP anonimizada"]}
    />
  );
}
