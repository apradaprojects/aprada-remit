"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Cuenta atrás sincronizada con la hora del SERVIDOR: se calcula el desfase entre el
 * reloj del navegador y el del servidor en el momento de renderizar, para que un reloj
 * local adelantado/atrasado no muestre un tiempo distinto del que aplicará la BD.
 */
export function QuoteCountdown({
  expiresAt,
  serverNow,
  expiredLabel = "Vencida",
  testId = "quote-countdown",
  warnBelowSeconds = 120,
}: {
  expiresAt: string;
  serverNow: number;
  expiredLabel?: string;
  testId?: string;
  warnBelowSeconds?: number;
}) {
  const router = useRouter();
  const [offset] = useState(() => serverNow - Date.now());
  const [remaining, setRemaining] = useState(() => new Date(expiresAt).getTime() - serverNow);

  useEffect(() => {
    const tick = () => {
      const left = new Date(expiresAt).getTime() - (Date.now() + offset);
      setRemaining(left);
      if (left <= 0) {
        clearInterval(id);
        router.refresh();
      }
    };
    const id = setInterval(tick, 1000);
    tick();
    return () => clearInterval(id);
  }, [expiresAt, offset, router]);

  const secs = Math.max(0, Math.floor(remaining / 1000));
  const hh = Math.floor(secs / 3600);
  const mm = String(Math.floor((secs % 3600) / 60)).padStart(2, "0");
  const ss = String(secs % 60).padStart(2, "0");
  return (
    <div
      className={cn(
        "inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium tabular",
        secs > warnBelowSeconds ? "bg-success-soft text-success" : secs > 0 ? "bg-warning-soft text-warning" : "bg-destructive-soft text-destructive",
      )}
      role="timer"
      aria-live="off"
      aria-label={`Tiempo restante ${hh ? `${hh}:` : ""}${mm}:${ss}`}
      data-testid={testId}
    >
      <Clock className="size-4" />
      {secs > 0 ? `${hh ? `${hh}:` : ""}${mm}:${ss}` : expiredLabel}
    </div>
  );
}
