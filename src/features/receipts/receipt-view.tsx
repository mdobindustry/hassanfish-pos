import type { SaleDetail } from "@/features/sales/queries";
import type { Settings } from "@/features/settings/schema";
import { formatQty, formatRs } from "@/lib/calculations/money";
import { UNIT_LABEL } from "@/features/catalog/schema";
import { dateTime } from "@/lib/dates";

const METHOD: Record<string, string> = { CASH: "Cash", BANK_TRANSFER: "Bank transfer", MOBILE_WALLET: "Mobile wallet", CARD: "Card", OTHER: "Other" };

/**
 * On-screen receipt in the same layout as the thermal print (58 mm ≈ 32 characters, 80 mm ≈ 48).
 * Phase 3 renders the same data to ESC/POS and to a print page.
 */
export function ReceiptView({ sale, settings, width = "MM58" }: { sale: SaleDetail; settings: Settings; width?: "MM58" | "MM80" }) {
  const rs = (v: { toString(): string }) => formatRs(v.toString(), { symbol: false });
  return (
    <div className={`mx-auto bg-white px-3 py-4 font-mono text-[12px] leading-snug text-black shadow-[var(--shadow-card)] print:px-1 print:py-0 print:shadow-none ${width === "MM58" ? "w-[58mm]" : "w-[80mm]"}`}>
      <p className="text-center text-sm font-bold uppercase">{settings.storeName}</p>
      <p className="text-center">{sale.branch.name}</p>
      {sale.branch.address && <p className="text-center">{sale.branch.address}</p>}
      {sale.branch.phone && <p className="text-center">Ph: {sale.branch.phone}</p>}
      {settings.receiptHeader && <p className="text-center">{settings.receiptHeader}</p>}
      <hr className="my-2 border-dashed border-black" />
      <p>Receipt: {sale.receiptNo}</p>
      <p>{dateTime.format(sale.createdAt)}</p>
      <p>Cashier: {sale.cashier.name}</p>
      {sale.status === "VOIDED" && <p className="mt-1 text-center font-bold">*** VOIDED ***</p>}
      <hr className="my-2 border-dashed border-black" />
      {sale.items.map((i) => (
        <div key={i.id} className="mb-1">
          <p className="break-words">{i.name}</p>
          <p className="flex justify-between">
            <span>
              {formatQty(i.quantity.toString())}
              {i.unit === "CUSTOM" ? ` ${i.unitLabel}` : UNIT_LABEL[i.unit]} x {rs(i.unitPrice)}
            </span>
            <span>{rs(i.lineTotal)}</span>
          </p>
        </div>
      ))}
      <hr className="my-2 border-dashed border-black" />
      <Line label="Subtotal" value={rs(sale.subtotal)} />
      {!sale.discountTotal.isZero() && <Line label="Discount" value={`-${rs(sale.discountTotal)}`} />}
      {!sale.taxTotal.isZero() && <Line label={settings.taxLabel} value={rs(sale.taxTotal)} />}
      {!sale.rounding.isZero() && <Line label="Rounding" value={rs(sale.rounding)} />}
      <p className="mt-1 flex justify-between text-sm font-bold">
        <span>TOTAL Rs</span>
        <span>{rs(sale.grandTotal)}</span>
      </p>
      {sale.payments.map((p) => (
        <Line key={p.id} label={METHOD[p.method]} value={rs(p.amount)} />
      ))}
      <Line label="Change" value={rs(sale.changeDue)} />
      <hr className="my-2 border-dashed border-black" />
      <p className="text-center">{settings.receiptFooter}</p>
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex justify-between">
      <span>{label}</span>
      <span>{value}</span>
    </p>
  );
}
