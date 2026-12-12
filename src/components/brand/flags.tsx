import { cn } from "@/lib/utils";

/** Banderas y monedas en SVG simple (los emojis de bandera no se ven en Windows). */
export function CurrencyFlag({ code, className }: { code: "EUR" | "USD" | "CAD" | "VES" | "USDT"; className?: string }) {
  const cls = cn("size-6 shrink-0 rounded-full ring-1 ring-black/5", className);
  switch (code) {
    case "EUR":
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden>
          <circle cx="12" cy="12" r="12" fill="#1f4fd8" />
          {Array.from({ length: 12 }, (_, i) => {
            const a = (i * Math.PI) / 6;
            return <circle key={i} cx={12 + 6.2 * Math.cos(a)} cy={12 + 6.2 * Math.sin(a)} r="1.05" fill="#ffd21f" />;
          })}
        </svg>
      );
    case "USD":
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden>
          <defs>
            <clipPath id="flag-us"><circle cx="12" cy="12" r="12" /></clipPath>
          </defs>
          <g clipPath="url(#flag-us)">
            <rect width="24" height="24" fill="#fff" />
            {[0, 2, 4, 6, 8, 10, 12].map((i) => (
              <rect key={i} y={i * 1.85} width="24" height="1.85" fill="#d22f3c" />
            ))}
            <rect width="11" height="11" fill="#2a3f8f" />
          </g>
        </svg>
      );
    case "CAD":
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden>
          <defs>
            <clipPath id="flag-ca"><circle cx="12" cy="12" r="12" /></clipPath>
          </defs>
          <g clipPath="url(#flag-ca)">
            <rect width="24" height="24" fill="#fff" />
            <rect width="6" height="24" fill="#d52b1e" />
            <rect x="18" width="6" height="24" fill="#d52b1e" />
            <path
              d="M12 5.2l1.1 2.2 1.2-.6-.5 3 1.7-1.6.4 1.2 1.6-.3-.6 1.9.8.4-2.9 2.3.3 1-2.6-.4V18h-.9v-3.7l-2.6.4.3-1-2.9-2.3.8-.4-.6-1.9 1.6.3.4-1.2 1.7 1.6-.5-3 1.2.6z"
              fill="#d52b1e"
            />
          </g>
        </svg>
      );
    case "VES":
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden>
          <defs>
            <clipPath id="flag-ve"><circle cx="12" cy="12" r="12" /></clipPath>
          </defs>
          <g clipPath="url(#flag-ve)">
            <rect width="24" height="8" fill="#ffcc00" />
            <rect y="8" width="24" height="8" fill="#00247d" />
            <rect y="16" width="24" height="8" fill="#cf142b" />
            {Array.from({ length: 8 }, (_, i) => {
              const a = Math.PI + ((i + 0.5) * Math.PI) / 8;
              return <circle key={i} cx={12 + 4.6 * Math.cos(a)} cy={13.6 + 4.6 * Math.sin(a)} r="0.55" fill="#fff" />;
            })}
          </g>
        </svg>
      );
    case "USDT":
      return (
        <svg viewBox="0 0 24 24" className={cls} aria-hidden>
          <circle cx="12" cy="12" r="12" fill="#26a17b" />
          <path d="M6.5 7h11v2.4h-4.2v1.2c2.6.2 4.4.8 4.4 1.5s-1.8 1.3-4.4 1.5V18h-2.6v-4.4c-2.6-.2-4.4-.8-4.4-1.5s1.8-1.3 4.4-1.5V9.4H6.5z" fill="#fff" />
        </svg>
      );
  }
}
