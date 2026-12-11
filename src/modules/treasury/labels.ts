export const MOVEMENT_LABELS: Record<string, string> = {
  opening_balance: "Saldo inicial",
  client_funds_in: "Fondos de cliente",
  payout_out: "Pago a beneficiario",
  refund_out: "Reembolso",
  bank_fee: "Gasto bancario",
  liquidity_purchase: "Compra de liquidez",
  liquidity_sale: "Venta de liquidez",
  internal_transfer: "Traspaso",
  adjustment: "Ajuste",
  reversal: "Retrocesión",
};

export const PURPOSE_LABELS: Record<string, string> = {
  collection: "Cobro a clientes",
  payout: "Pagos a beneficiarios",
  liquidity: "Liquidez",
  operating: "Operativa",
};

export const LEDGER_TYPE_LABELS: Record<string, string> = {
  asset: "Activo",
  liability: "Pasivo",
  equity: "Patrimonio",
  income: "Ingresos",
  expense: "Gastos",
};
