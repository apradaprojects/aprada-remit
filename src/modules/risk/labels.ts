export const RISK_RULES: Record<string, { label: string; help: string }> = {
  velocity: { label: "Velocidad", help: "Varias órdenes del mismo cliente en una hora." },
  structuring: { label: "Posible fraccionamiento", help: "Varias órdenes en 24 h que suman cerca del límite diario." },
  new_account_high_amount: { label: "Cuenta nueva, importe alto", help: "Cliente registrado hace poco que envía un importe elevado." },
  new_beneficiary_high_amount: { label: "Beneficiario nuevo, importe alto", help: "Beneficiario dado de alta justo antes de un envío elevado." },
  shared_payout_account: { label: "Cuenta de destino compartida", help: "La cuenta en Venezuela figura en beneficiarios de otros clientes." },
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
