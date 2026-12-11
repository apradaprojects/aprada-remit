export const REPORT_STATUS = {
  pending: { label: "Pendiente", variant: "muted" },
  generated: { label: "Generado", variant: "secondary" },
  sent: { label: "Enviado", variant: "success" },
  failed: { label: "Con error", variant: "destructive" },
} as const;
