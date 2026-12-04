"use client";

/** Prints the report as shown (filters and buttons are hidden on paper). */
export function PrintPageButton() {
  return (
    <button type="button" onClick={() => window.print()} className="inline-flex h-10 items-center rounded-full border border-line bg-white px-4 text-sm font-semibold text-navy-900 hover:border-navy-700 print:hidden">
      Print report
    </button>
  );
}
