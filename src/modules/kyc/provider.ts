/**
 * Puerto de verificación de identidad. Hoy: revisión manual por el personal.
 * Mañana: proveedor KYC externo (requiere contrato y credenciales) sin cambiar el resto.
 */
export type KycDecision = "approved" | "rejected" | "in_review";

export interface KycSession {
  verificationId: string;
  provider: string;
  redirectUrl?: string;
}

export interface KycProvider {
  readonly name: string;
  startVerification(userId: string): Promise<KycSession>;
  handleResult(payload: unknown): Promise<{ verificationId: string; decision: KycDecision; reason?: string }>;
}
