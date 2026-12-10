/**
 * Estados de una operación. Espejo de public.order_status y de
 * app.order_transition_allowed() (una prueba verifica que coinciden con la BD).
 */
export const ORDER_STATUSES = [
  "quote_accepted",
  "pending_payment",
  "proof_uploaded",
  "payment_under_review",
  "funds_confirmed",
  "pending_payout",
  "payout_sent",
  "beneficiary_paid",
  "completed",
  "payment_expired",
  "payment_not_found",
  "payment_rejected",
  "cancelled",
  "under_review",
  "refund_pending",
  "refunded",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];
type Tone = "neutral" | "info" | "success" | "warning" | "danger";

export const ORDER_STATUS_LABELS: Record<OrderStatus, { es: string; en: string; tone: Tone }> = {
  quote_accepted: { es: "Cotización aceptada", en: "Quote accepted", tone: "info" },
  pending_payment: { es: "Pendiente de pago", en: "Awaiting payment", tone: "warning" },
  proof_uploaded: { es: "Comprobante adjuntado", en: "Receipt uploaded", tone: "info" },
  payment_under_review: { es: "Pago en comprobación", en: "Payment being checked", tone: "info" },
  funds_confirmed: { es: "Fondos confirmados", en: "Funds confirmed", tone: "success" },
  pending_payout: { es: "Pendiente de ejecución en Venezuela", en: "Pending payout in Venezuela", tone: "info" },
  payout_sent: { es: "Transferencia realizada", en: "Payout sent", tone: "success" },
  beneficiary_paid: { es: "Beneficiario pagado", en: "Recipient paid", tone: "success" },
  completed: { es: "Operación completada", en: "Completed", tone: "success" },
  payment_expired: { es: "Plazo de pago vencido", en: "Payment window expired", tone: "neutral" },
  payment_not_found: { es: "Pago no localizado", en: "Payment not found", tone: "danger" },
  payment_rejected: { es: "Pago rechazado", en: "Payment rejected", tone: "danger" },
  cancelled: { es: "Operación cancelada", en: "Cancelled", tone: "neutral" },
  under_review: { es: "Operación en revisión", en: "Under review", tone: "warning" },
  refund_pending: { es: "Reembolso pendiente", en: "Refund pending", tone: "warning" },
  refunded: { es: "Operación reembolsada", en: "Refunded", tone: "neutral" },
};

/** Línea temporal principal que ve el cliente */
export const HAPPY_PATH: OrderStatus[] = [
  "quote_accepted",
  "pending_payment",
  "proof_uploaded",
  "payment_under_review",
  "funds_confirmed",
  "pending_payout",
  "payout_sent",
  "beneficiary_paid",
  "completed",
];

export const ORDER_TRANSITIONS: ReadonlyArray<readonly [OrderStatus, OrderStatus]> = [
  ["quote_accepted", "pending_payment"],
  ["quote_accepted", "cancelled"],
  ["pending_payment", "proof_uploaded"],
  ["pending_payment", "payment_under_review"],
  ["pending_payment", "payment_expired"],
  ["pending_payment", "cancelled"],
  ["proof_uploaded", "payment_under_review"],
  ["proof_uploaded", "proof_uploaded"],
  ["proof_uploaded", "cancelled"],
  ["payment_under_review", "funds_confirmed"],
  ["payment_under_review", "payment_not_found"],
  ["payment_under_review", "payment_rejected"],
  ["payment_under_review", "under_review"],
  ["payment_not_found", "payment_under_review"],
  ["payment_not_found", "cancelled"],
  ["payment_expired", "payment_under_review"],
  ["payment_expired", "cancelled"],
  ["payment_rejected", "refund_pending"],
  ["payment_rejected", "cancelled"],
  ["funds_confirmed", "pending_payout"],
  ["funds_confirmed", "under_review"],
  ["funds_confirmed", "refund_pending"],
  ["pending_payout", "payout_sent"],
  ["pending_payout", "under_review"],
  ["pending_payout", "refund_pending"],
  ["payout_sent", "beneficiary_paid"],
  ["payout_sent", "under_review"],
  ["beneficiary_paid", "completed"],
  ["under_review", "payment_under_review"],
  ["under_review", "funds_confirmed"],
  ["under_review", "pending_payout"],
  ["under_review", "payout_sent"],
  ["under_review", "refund_pending"],
  ["under_review", "cancelled"],
  ["refund_pending", "refunded"],
];

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS.some(([f, t]) => f === from && t === to);
}

export function nextStatuses(from: OrderStatus): OrderStatus[] {
  return ORDER_TRANSITIONS.filter(([f]) => f === from).map(([, t]) => t);
}

/** Variante de Badge para cada tono */
export const TONE_BADGE = {
  neutral: "muted",
  info: "secondary",
  success: "success",
  warning: "warning",
  danger: "destructive",
} as const;

export function statusBadge(status: string) {
  const s = ORDER_STATUS_LABELS[status as OrderStatus] ?? { es: status, en: status, tone: "neutral" as const };
  return { label: s.es, variant: TONE_BADGE[s.tone] };
}

/** Estados en los que la operación sigue viva (no terminal) */
export const OPEN_STATUSES: OrderStatus[] = [
  "quote_accepted", "pending_payment", "proof_uploaded", "payment_under_review", "payment_not_found",
  "funds_confirmed", "pending_payout", "payout_sent", "beneficiary_paid", "under_review", "refund_pending",
];

/** Estados que requieren motivo al llegar a ellos (espejo de admin_transition_order) */
export const REASON_REQUIRED: OrderStatus[] = ["cancelled", "under_review", "payment_rejected", "payment_not_found", "refund_pending"];

/** Permiso necesario para llevar una orden a cada estado (espejo de app.order_status_permission) */
export function statusPermission(to: OrderStatus): "orders.approve_payout" | "orders.manage" {
  return ["pending_payout", "payout_sent", "beneficiary_paid", "refunded"].includes(to) ? "orders.approve_payout" : "orders.manage";
}

/** Texto del botón del Back Office para cada destino */
export const ACTION_LABELS: Partial<Record<OrderStatus, string>> = {
  payment_under_review: "Pasar a comprobación",
  funds_confirmed: "Confirmar fondos recibidos",
  payment_not_found: "Pago no localizado",
  payment_rejected: "Rechazar pago",
  pending_payout: "Aprobar pago en Venezuela",
  beneficiary_paid: "Confirmar beneficiario pagado",
  completed: "Completar operación",
  under_review: "Poner en revisión",
  refund_pending: "Iniciar reembolso",
  refunded: "Marcar reembolsada",
  cancelled: "Cancelar operación",
  proof_uploaded: "Volver a comprobante adjuntado",
};
