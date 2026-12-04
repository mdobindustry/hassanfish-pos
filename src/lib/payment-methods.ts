/** Payment methods (client-safe). MOBILE_WALLET is kept only for older records ("JazzCash / Easypaisa" before they were split). */
export const PAYMENT_METHODS = ["CASH", "EASYPAISA", "JAZZCASH", "BANK_TRANSFER", "CARD", "OTHER", "MOBILE_WALLET"] as const;
export type PaymentMethodKey = (typeof PAYMENT_METHODS)[number];

/** Methods offered for new payments, in the order shown. */
export const NEW_PAYMENT_METHODS = ["CASH", "EASYPAISA", "JAZZCASH", "BANK_TRANSFER", "CARD", "OTHER"] as const satisfies readonly PaymentMethodKey[];

export const METHOD_LABEL: Record<PaymentMethodKey, string> = {
  CASH: "Cash",
  EASYPAISA: "EasyPaisa",
  JAZZCASH: "JazzCash",
  BANK_TRANSFER: "Bank transfer",
  CARD: "Card",
  OTHER: "Other",
  MOBILE_WALLET: "Mobile wallet",
};

export const methodLabel = (m: string) => METHOD_LABEL[m as PaymentMethodKey] ?? m;
