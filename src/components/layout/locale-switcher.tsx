"use client";

import { useTransition } from "react";
import { setLocale } from "@/app/actions/locale";
import { cn } from "@/lib/utils";

export function LocaleSwitcher({ locale }: { locale: "es" | "en" }) {
  const [pending, startTransition] = useTransition();
  return (
    <div role="group" aria-label="Idioma / Language" className="inline-flex rounded-md border p-0.5 text-xs">
      {(["es", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          disabled={pending}
          aria-pressed={locale === l}
          onClick={() => startTransition(() => setLocale(l))}
          className={cn(
            "rounded px-2 py-1 font-medium uppercase transition-colors",
            locale === l ? "bg-navy-900 text-white" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
