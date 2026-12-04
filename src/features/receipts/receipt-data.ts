import type { SaleDetail } from "@/features/sales/queries";
import type { Settings } from "@/features/settings/schema";
import type { ReceiptData } from "@/features/printing/receipt-text";
import { formatQty, formatRs } from "@/lib/calculations/money";
import { UNIT_LABEL } from "@/features/catalog/schema";
import { dateTime } from "@/lib/dates";

const METHOD: Record<string, string> = { CASH: "Cash", BANK_TRANSFER: "Bank transfer", MOBILE_WALLET: "Mobile wallet", CARD: "Card", OTHER: "Other" };
const rs = (v: { toString(): string }) => formatRs(v.toString(), { symbol: false });

/** Same content as the on-screen receipt, as plain data for the thermal printer. */
export function toReceiptData(sale: SaleDetail, settings: Settings): ReceiptData {
  return {
    storeName: settings.storeName,
    branchName: sale.branch.name,
    branchAddress: sale.branch.address,
    branchPhone: sale.branch.phone,
    header: settings.receiptHeader,
    footer: settings.receiptFooter,
    receiptNo: sale.receiptNo,
    dateTime: dateTime.format(sale.createdAt),
    cashier: sale.cashier.name,
    voided: sale.status === "VOIDED",
    items: sale.items.map((i) => ({ name: i.name, qty: formatQty(i.quantity.toString()), unit: i.unit === "CUSTOM" ? ` ${i.unitLabel ?? ""}` : UNIT_LABEL[i.unit], rate: rs(i.unitPrice), amount: rs(i.lineTotal) })),
    subtotal: rs(sale.subtotal),
    discount: sale.discountTotal.isZero() ? null : rs(sale.discountTotal),
    tax: sale.taxTotal.isZero() ? null : { label: settings.taxLabel, amount: rs(sale.taxTotal) },
    rounding: sale.rounding.isZero() ? null : rs(sale.rounding),
    total: rs(sale.grandTotal),
    payments: sale.payments.map((p) => ({ label: METHOD[p.method], amount: rs(p.amount) })),
    change: rs(sale.changeDue),
  };
}
