/**
 * Puerto de notificaciones. Canales previstos: in_app (Fase 3), email (requiere
 * proveedor y credenciales), WhatsApp Business (futuro, requiere alta en Meta).
 */
export interface NotificationMessage {
  userId: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  orderId?: string;
}

export interface NotificationChannel {
  readonly channel: "in_app" | "email" | "whatsapp" | "sms";
  isConfigured(): boolean;
  send(message: NotificationMessage): Promise<{ ok: boolean; error?: string }>;
}
