import type { SourceCurrency } from "@/lib/money";

export type PayoutCurrency = "VES" | "USDT";

/** Mensaje que el asistente responde. Los botones (máx. 3) y la lista (máx. 10) son opcionales. */
export interface BotReply {
  text: string;
  buttons?: { id: string; title: string }[];
  list?: { button: string; rows: { id: string; title: string; description?: string }[] };
}

/** Lo que llega del cliente: texto libre o la opción pulsada (id de botón o de fila de lista). */
export interface BotInput {
  text: string;
  optionId?: string;
}

export type BotState =
  | { step: "idle" }
  | { step: "pick_beneficiary"; ids: string[]; amount?: string; currency?: SourceCurrency }
  | { step: "amount"; beneficiaryId: string; beneficiaryName: string; payout: PayoutCurrency }
  | {
      step: "confirm";
      beneficiaryId: string;
      beneficiaryName: string;
      quoteId: string;
      currency: SourceCurrency;
      payout: PayoutCurrency;
      cardAvailable: boolean;
    };

export interface LinkedClient {
  userId: string;
  firstName: string;
  kycApproved: boolean;
  defaultCurrency: SourceCurrency;
}

export interface BeneficiaryOption {
  id: string;
  name: string;
  account: string;
  payout: PayoutCurrency;
}

export interface QuoteView {
  id: string;
  currency: SourceCurrency;
  payout: PayoutCurrency;
  sendAmount: string;
  feeAmount: string;
  rate: string;
  receiveAmount: string;
  expiresAt: string;
}

export interface OrderView {
  id: string;
  reference: string;
  status: string;
  currency: SourceCurrency;
  payout: PayoutCurrency;
  sendAmount: string;
  receiveAmount: string;
  beneficiaryName: string;
  paymentMethod: "bank_transfer" | "card";
  paymentDueAt: string | null;
  instructions: {
    bank: string;
    holder: string;
    amount: number | string;
    currency: SourceCurrency;
    concept: string;
    details: Record<string, string> | null;
  } | null;
  createdAt: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Puerto del asistente: todo acceso a datos pasa por aquí. La implementación real
 * (server.ts) usa las funciones de la base de datos; las pruebas usan una falsa.
 */
export interface BotPort {
  siteUrl: string;
  client: LinkedClient | null;
  /** Hay una persona del equipo atendiendo esta conversación: el asistente calla */
  handoffOpen: boolean;
  openHandoff(reason: string): Promise<void>;
  closeHandoff(): Promise<void>;
  link(code: string): Promise<Result<{ firstName: string }>>;
  activeRates(currency: SourceCurrency): Promise<{ payout: PayoutCurrency; rate: string; min: string; max: string }[]>;
  beneficiaries(): Promise<BeneficiaryOption[]>;
  createQuote(currency: SourceCurrency, amount: string, payout: PayoutCurrency): Promise<Result<QuoteView>>;
  cancelQuote(quoteId: string): Promise<void>;
  createOrder(quoteId: string, beneficiaryId: string, method: "bank_transfer" | "card"): Promise<Result<OrderView>>;
  cardAvailable(currency: SourceCurrency): Promise<boolean>;
  recentOrders(): Promise<OrderView[]>;
  orderByReference(reference: string): Promise<OrderView | null>;
}
