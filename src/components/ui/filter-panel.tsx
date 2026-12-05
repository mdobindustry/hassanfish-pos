"use client";

import { useState, type ReactNode } from "react";

/** Phones: filters fold away behind one "Filters" button so the results are on screen first. From 640px they are always shown. */
export function FilterPanel({ children, active = 0, label = "Filters" }: { children: ReactNode; active?: number; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="print:hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="mb-3 flex h-11 w-full items-center justify-between rounded-xl border border-line bg-white px-4 text-sm font-semibold text-navy-900 shadow-xs sm:hidden"
      >
        <span className="flex items-center gap-2">
          <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
            <path d="M3 5h18M6 12h12M10 19h4" />
          </svg>
          {label}
          {active > 0 && <span className="rounded-full bg-brand-red px-2 py-0.5 text-xs text-white">{active}</span>}
        </span>
        <span aria-hidden className={`transition ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      <div className={open ? "block" : "hidden sm:block"}>{children}</div>
    </div>
  );
}
