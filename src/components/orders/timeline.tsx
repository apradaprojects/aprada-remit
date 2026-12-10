import { CheckCircle2, Circle, CircleDot } from "lucide-react";
import { formatMadrid } from "@/lib/time";
import { ORDER_STATUS_LABELS, type OrderStatus } from "@/modules/orders/status";
import { cn } from "@/lib/utils";

export type HistoryRow = { id: string; from_status: string | null; to_status: string; reason: string | null; created_at: string };

/** Historial de estados (inmutable en BD). El último es el estado actual. */
export function OrderTimeline({ history, showReasons = true }: { history: HistoryRow[]; showReasons?: boolean }) {
  return (
    <ol className="space-y-3" data-testid="order-timeline">
      {history.map((h, i) => {
        const last = i === history.length - 1;
        const label = ORDER_STATUS_LABELS[h.to_status as OrderStatus]?.es ?? h.to_status;
        const Icon = last ? CircleDot : CheckCircle2;
        return (
          <li key={h.id} className="flex gap-3">
            <Icon className={cn("mt-0.5 size-4 shrink-0", last ? "text-navy-800" : "text-success")} />
            <div className="min-w-0">
              <p className={cn("text-sm", last && "font-semibold")}>{label}</p>
              <p className="text-xs text-muted-foreground tabular">{formatMadrid(h.created_at, { dateStyle: "short", timeStyle: "medium" })}</p>
              {showReasons && h.reason && <p className="text-xs text-muted-foreground">{h.reason}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Próximos pasos del camino normal (solo informativo para el cliente) */
export function UpcomingSteps({ steps }: { steps: OrderStatus[] }) {
  if (steps.length === 0) return null;
  return (
    <ol className="mt-3 space-y-2 border-t pt-3">
      {steps.map((s) => (
        <li key={s} className="flex items-center gap-3 text-sm text-muted-foreground">
          <Circle className="size-4 shrink-0" />{ORDER_STATUS_LABELS[s].es}
        </li>
      ))}
    </ol>
  );
}
