"use client";

import { useTransition } from "react";
import { setLocale } from "@/app/actions/locale";
import { cn } from "@/lib/utils";

export function LocaleSwitcher({ locale, tone = "light" }: { locale: "es" | "en"; tone?: "light" | "dark" }) {
  const [pending, startTransition] = useTransition();
  const dark = tone === "dark";
  return (
    <div
      role="group"
      aria-label="Idioma / Language"
      className={cn("inline-flex rounded-full border p-0.5 text-xs", dark ? "border-white/25" : "border-border")}
    >
      {(["es", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          disabled={pending}
          aria-pressed={locale === l}
          onClick={() => startTransition(() => setLocale(l))}
          className={cn(
            "rounded-full px-2.5 py-1 font-semibold uppercase transition-colors",
            locale === l
              ? dark ? "bg-white text-navy-900" : "bg-navy-900 text-white"
              : dark ? "text-white/75 hover:text-white" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
