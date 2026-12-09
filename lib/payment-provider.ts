export type PaymentOrder = { id: string; amountCents: number; currency: string };
export type PaymentState = "authorized" | "captured" | "cancelled" | "declined";
export type ProviderPayment = PaymentOrder & { state: PaymentState; reference: string };

export interface PaymentProvider {
  name: string;
  authorize(order: PaymentOrder): Promise<ProviderPayment | null>;
  capture(order: PaymentOrder): Promise<ProviderPayment>;
  cancel(order: PaymentOrder): Promise<ProviderPayment>;
  read(order: PaymentOrder): Promise<ProviderPayment | null>;
}

export class PaymentOutcomeUnknown extends Error {}
