"use client";

/** Opens the browser's print dialog for this page (choose "Save as PDF" there for a PDF file). */
export function PrintThis({ label = "Print", primary }: { label?: string; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className={`inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold sm:h-10 print:hidden ${primary ? "bg-brand-red text-white hover:bg-brand-red-dark" : "border border-line bg-white text-navy-900 hover:border-navy-700"}`}
    >
      <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z" />
      </svg>
      {label}
    </button>
  );
}
