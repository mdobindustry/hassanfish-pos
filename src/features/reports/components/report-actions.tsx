"use client";

import { useState } from "react";
import { PrintButtons } from "@/features/printing/smart-print";
import { escpos, twoCol, wrap, type Line, type Width } from "@/features/printing/receipt-text";

export type SummaryRow = { label: string; value: string; bold?: boolean } | { heading: string };
export type ReceiptSummary = { storeName: string; title: string; period: string; branch: string; generated: string; rows: SummaryRow[] };

function summaryLines(s: ReceiptSummary, w: Width): Line[] {
  const L: Line[] = [{ text: s.storeName.toUpperCase(), bold: true, center: true }, { text: s.title, bold: true, center: true }];
  for (const t of [s.period, `Branch: ${s.branch}`]) for (const x of wrap(t, w)) L.push({ text: x, center: true });
  L.push({ text: "-".repeat(w) });
  for (const r of s.rows) {
    if ("heading" in r) {
      L.push({ text: "-".repeat(w) });
      L.push({ text: r.heading.toUpperCase(), bold: true });
    } else L.push({ text: twoCol(r.label, r.value, w), bold: r.bold });
  }
  L.push({ text: "-".repeat(w) });
  for (const x of wrap(`Generated ${s.generated}`, w)) L.push({ text: x, center: true });
  return L;
}

/** On-screen / browser preview of the receipt-printer summary. */
function SummaryPaper({ s, mm }: { s: ReceiptSummary; mm: 58 | 80 }) {
  const w: Width = mm === 58 ? 32 : 48;
  return (
    <pre style={{ width: `${mm}mm`, fontFamily: "monospace", fontSize: mm === 58 ? 10 : 11, lineHeight: 1.35, whiteSpace: "pre-wrap", margin: 0, padding: "2mm" }}>
      {summaryLines(s, w).map((l, i) => (
        <div key={i} style={{ textAlign: l.center ? "center" : undefined, fontWeight: l.bold ? 700 : undefined }}>
          {l.text || " "}
        </div>
      ))}
    </pre>
  );
}

/** Print the full report (A4 / any printer), save it as PDF, or print a short summary on the receipt printer. */
export function ReportActions({ summary }: { summary: ReceiptSummary }) {
  const [pdfHint, setPdfHint] = useState(false);
  // The pop-up opens towards the side with room, so it is never cut off by the screen edge.
  const [alignEnd, setAlignEnd] = useState(false);
  const b = "inline-flex h-10 items-center rounded-full px-4 text-sm font-semibold";
  return (
    <div className="flex flex-wrap items-start gap-2 print:hidden">
      <button type="button" onClick={() => window.print()} className={`${b} bg-brand-red text-white hover:bg-brand-red-dark`}>
        Print report
      </button>
      <button
        type="button"
        onClick={() => {
          setPdfHint(true);
          const old = document.title;
          document.title = `${summary.title} - ${summary.period} - ${summary.branch}`.replace(/[\\/:*?"<>|]/g, "-");
          window.print();
          document.title = old;
        }}
        className={`${b} border border-line bg-white text-navy-900 hover:border-navy-700`}
      >
        Save as PDF
      </button>
      {/* Phones: the panel opens in the page at full width; wider screens: a small pop-up under the button. */}
      <details
        className="relative open:basis-full sm:open:basis-auto"
        data-testid="receipt-printer"
        onToggle={(e) => setAlignEnd(e.currentTarget.getBoundingClientRect().left + 288 > window.innerWidth - 8)}
      >
        <summary
          onClick={(e) => setAlignEnd(e.currentTarget.getBoundingClientRect().left + 288 > window.innerWidth - 8)}
          className={`${b} cursor-pointer list-none border border-line bg-white text-navy-900 hover:border-navy-700`}>Receipt printer…</summary>
        <div className={`mt-2 w-full rounded-xl border border-line bg-white p-3 shadow-xl sm:absolute sm:z-20 sm:w-72 ${alignEnd ? "sm:end-0" : "sm:start-0"}`}>
          <p className="mb-2 text-xs text-muted">Prints the financial summary on the till&apos;s thermal printer (58/80 mm).</p>
          <PrintButtons label="Print summary" node={(mm) => <SummaryPaper s={summary} mm={mm} />} bytes={(w, cut) => escpos(summaryLines(summary, w), { cut })} />
        </div>
      </details>
      {pdfHint && <p className="basis-full text-xs text-muted">In the print window choose “Save as PDF” (or “Microsoft Print to PDF”) as the printer.</p>}
    </div>
  );
}
