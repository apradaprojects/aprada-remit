import { FlaskConical } from "lucide-react";

export function DemoBanner({ text }: { text: string }) {
  return (
    <div className="bg-navy-950 text-white/80">
      <p className="mx-auto flex max-w-6xl items-center justify-center gap-2 px-4 py-1.5 text-center text-xs">
        <FlaskConical className="size-3.5 shrink-0" aria-hidden />
        {text}
      </p>
    </div>
  );
}
