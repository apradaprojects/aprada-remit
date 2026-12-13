import { cn } from "@/lib/utils";

/** Isotipo YUYO: dos trayectorias que convergen en una Y (origen → destino). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="12 8 76 91" aria-hidden="true" className={cn("h-8 w-auto", className)}>
      <g fill="none" strokeWidth="17" strokeLinecap="round">
        <path stroke="var(--yuyo-green)" d="M80 17C80 43 50 41 50 63" />
        <path stroke="var(--yuyo-teal)" d="M20 17C20 43 50 41 50 63V90" />
      </g>
    </svg>
  );
}

/** Logotipo horizontal. `inverted` = sobre fondo azul marino. */
export function Logo({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark className="h-7 sm:h-8" />
      <svg viewBox="0 -2 272.5 70" role="img" aria-label="YUYO" className={cn("h-4 w-auto sm:h-[18px]", inverted ? "text-white" : "text-[#102D46]")}>
        <path fill="currentColor" d="M22.5 66V39.1L0 0H14.6L28.9 24.8L43.2 0H57.7L35.2 39.1V66ZM98 67.4Q90 67.4 84 64.1Q78 60.9 74.6 55Q71.2 49.2 71.2 41.2V0.1L83.8 0V41.2Q83.8 44.4 84.9 47.1Q86 49.7 88 51.7Q89.9 53.6 92.5 54.6Q95.1 55.6 98 55.6Q101 55.6 103.6 54.6Q106.2 53.5 108.2 51.6Q110.1 49.7 111.2 47Q112.2 44.4 112.2 41.2V0H124.9V41.2Q124.9 49.2 121.5 55Q118.1 60.9 112 64.1Q106 67.4 98 67.4ZM160.9 66V39.1L138.3 0H152.9L167.2 24.8L181.5 0H196.1L173.5 39.1V66ZM237.8 67.4Q227.9 67.4 220.7 63.1Q213.5 58.8 209.7 51Q205.8 43.3 205.8 33Q205.8 22.7 209.7 15Q213.5 7.2 220.7 2.9Q227.9 -1.4 237.8 -1.4Q247.7 -1.4 254.9 2.9Q262 7.2 265.9 15Q269.8 22.7 269.8 33Q269.8 43.3 265.9 51Q262 58.8 254.9 63.1Q247.7 67.4 237.8 67.4ZM237.8 55.6Q244.1 55.7 248.2 52.9Q252.4 50.1 254.5 45Q256.6 39.9 256.6 33Q256.6 26.1 254.5 21.1Q252.4 16 248.2 13.2Q244.1 10.5 237.8 10.4Q231.5 10.3 227.3 13.1Q223.2 15.9 221.1 21Q219 26.1 219 33Q219 39.9 221.1 44.9Q223.2 50 227.3 52.8Q231.5 55.5 237.8 55.6Z" />
      </svg>
    </span>
  );
}
