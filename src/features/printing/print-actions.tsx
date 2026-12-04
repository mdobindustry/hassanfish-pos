"use client";

import Link from "next/link";
import { escpos, receiptLines, type ReceiptData } from "./receipt-text";
import { ReceiptPaper } from "./papers";
import { PrintButtons } from "./smart-print";

/** Under a saved receipt: Print bill (Bluetooth printer if set up, else the print dialog) + Choose printer…. */
export function PrintActions({ receipt }: { receipt: ReceiptData }) {
  return (
    <div className="mx-auto mt-4 max-w-md space-y-2 print:hidden">
      <PrintButtons label="Print bill" node={(mm) => <ReceiptPaper data={receipt} mm={mm} />} bytes={(w, cut) => escpos(receiptLines(receipt, w), { cut })} />
      <p className="text-center text-xs text-muted">
        <Link href="/pos/printer" className="font-semibold underline">Printer setup &amp; test</Link>
      </p>
    </div>
  );
}
