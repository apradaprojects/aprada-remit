export const INCIDENT_STATUS = {
  open: { label: "Abierta", variant: "destructive" },
  investigating: { label: "En investigación", variant: "warning" },
  resolved: { label: "Resuelta", variant: "success" },
  closed: { label: "Cerrada", variant: "muted" },
} as const;

export const INCIDENT_SEVERITY = {
  low: { label: "Baja", variant: "muted" },
  medium: { label: "Media", variant: "secondary" },
  high: { label: "Alta", variant: "warning" },
  critical: { label: "Crítica", variant: "destructive" },
} as const;

export const INCIDENT_CATEGORY: Record<string, string> = {
  payment: "Cobro al cliente",
  payout: "Pago en Venezuela",
  kyc: "Identidad (KYC)",
  fraud: "Sospecha de fraude",
  fx: "Tasa / cambio",
  treasury: "Tesorería",
  technical: "Técnica",
  other: "Otra",
};
