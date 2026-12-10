/**
 * Puertos de verificación de pagos entrantes y de ejecución de pagos en Venezuela.
 * Versión 1: ejecución manual por el administrador desde el Back Office.
 */
export interface PaymentVerifier {
  readonly name: string;
  findIncomingPayment(orderReference: string): Promise<{ amount: string; currency: string; reference: string } | null>;
}

export type PayoutResult =
  | { status: "manual_required" }
  | { status: "sent"; providerReference: string }
  | { status: "failed"; error: string };

export interface PayoutProvider {
  readonly name: string;
  isAutomated(): boolean;
  execute(input: { orderId: string; amountVes: string; destination: Record<string, string> }): Promise<PayoutResult>;
}

export class ManualPayoutProvider implements PayoutProvider {
  readonly name = "manual";
  isAutomated() {
    return false;
  }
  async execute(): Promise<PayoutResult> {
    return { status: "manual_required" };
  }
}
