import { Hourglass } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export function ComingSoon({ title, description, phase }: { title: string; description: string; phase: number }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-white px-6 py-16 text-center">
      <span className="flex size-11 items-center justify-center rounded-full bg-navy-50 text-navy-700">
        <Hourglass className="size-5" />
      </span>
      <h2 className="text-lg font-semibold text-navy-950">{title}</h2>
      <p className="max-w-md text-sm text-muted-foreground">{description}</p>
      <Badge variant="muted">Fase {phase}</Badge>
    </div>
  );
}
