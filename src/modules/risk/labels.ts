export const RISK_RULES: Record<string, { label: string; help: string }> = {
  velocity: { label: "Velocidad", help: "Varias órdenes del mismo cliente en una hora." },
  structuring: { label: "Posible fraccionamiento", help: "Varias órdenes en 24 h que suman cerca del límite diario." },
  new_account_high_amount: { label: "Cuenta nueva, importe alto", help: "Cliente registrado hace poco que envía un importe elevado." },
  new_beneficiary_high_amount: { label: "Beneficiario nuevo, importe alto", help: "Beneficiario dado de alta justo antes de un envío elevado." },
  shared_payout_account: { label: "Cuenta de destino compartida", help: "La cuenta bancaria o wallet USDT de destino figura en beneficiarios de otros clientes." },
  card_amount_mismatch: { label: "Importe de tarjeta distinto", help: "Stripe confirmó un cobro cuyo importe o moneda no coincide con la operación." },
  card_payment_unexpected: { label: "Cobro con tarjeta inesperado", help: "Llegó un cobro con tarjeta para una operación que ya no lo esperaba (cancelada, pagada u otro estado). Revisa y reembolsa en Stripe si procede." },
  shared_phone: { label: "Teléfono compartido", help: "El teléfono del cliente coincide con el de otro cliente: posible misma persona con otra cuenta." },
  shared_device: { label: "Dispositivo compartido", help: "El mismo dispositivo se ha usado para entrar en varias cuentas de cliente." },
  shared_card: { label: "Tarjeta de otro cliente", help: "La tarjeta ya se usó en operaciones de otro cliente: el pago debe hacerse con una tarjeta propia. Bloquea el pago hasta revisarlo." },
  express_structuring: { label: "Fraccionamiento (exprés)", help: "Varios envíos exprés en pocos días que se acercan al límite trimestral." },
  card_dispute: { label: "Disputa de tarjeta", help: "El titular de la tarjeta abrió una disputa (contracargo). El pago al beneficiario queda bloqueado." },
  repeated_cancellations: { label: "Cancelaciones repetidas", help: "Varias órdenes canceladas o vencidas en 7 días." },
  duplicate_payment_proof: { label: "Comprobante reutilizado", help: "Se intentó usar un justificante de pago ya presentado en otra operación." },
  duplicate_identity_document: { label: "Documento duplicado", help: "El documento de identidad ya pertenece a otro cliente." },
};

export const RISK_SEVERITY = {
  low: { label: "Baja", variant: "muted" },
  medium: { label: "Media", variant: "warning" },
  high: { label: "Alta · bloquea el pago", variant: "destructive" },
} as const;

export const RISK_STATUS = {
  open: { label: "Pendiente", variant: "warning" },
  dismissed: { label: "Descartada", variant: "muted" },
  confirmed: { label: "Confirmada", variant: "destructive" },
} as const;
