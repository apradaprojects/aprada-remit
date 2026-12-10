import { CheckCircle2 } from "lucide-react";
import { PageHeader } from "./page-header";
import { ComingSoon } from "@/components/layout/coming-soon";

/** Módulo cuyo esquema de BD ya existe pero cuya interfaz llega en una fase posterior. */
export function ModulePlaceholder({
  title,
  description,
  phase,
  ready,
}: {
  title: string;
  description: string;
  phase: number;
  ready: string[];
}) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <ComingSoon title={`${title}: interfaz en la Fase ${phase}`} description="La estructura de datos y sus reglas de integridad ya están creadas y probadas." phase={phase} />
        <div className="rounded-xl border bg-white p-5">
          <p className="text-sm font-medium text-navy-950">Ya preparado en base de datos</p>
          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
            {ready.map((r) => (
              <li key={r} className="flex gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />{r}</li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
