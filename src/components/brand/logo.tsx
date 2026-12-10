import { cn } from "@/lib/utils";

/** Isotipo: dos trazos que convergen (envío) sobre cuadrado marino. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8", className)}>
      <rect width="32" height="32" rx="8" fill="currentColor" />
      <path d="M9 22 L16 9 L23 22" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12.5 17.5 H19.5" fill="none" stroke="#7fb59a" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 sm:gap-2.5", className)}>
      <LogoMark className={cn("size-7 sm:size-8", inverted ? "text-white/10" : "text-navy-900")} />
      <span className={cn("text-[13px] leading-none font-semibold tracking-[0.06em] sm:text-[15px] sm:tracking-[0.14em]", inverted ? "text-white" : "text-navy-900")}>
        APRADA<span className={cn("ml-1 font-normal sm:ml-1.5", inverted ? "text-white/60" : "text-muted-foreground")}>REMIT</span>
      </span>
    </span>
  );
}
