"use client";

import Link from "next/link";
import { useState } from "react";
import { FilterPanel } from "@/components/ui/filter-panel";
import { PERIOD_LABEL, REPORT_PERIODS } from "@/features/reports/period";

/** GET form for purchase history / report: search, item, supplier and a period (or all time). */
export function PurchaseFilters({
  action,
  values,
  items,
  allowAll = true,
  showSupplier = true,
  showStatus = false,
}: {
  action: string;
  values: { q: string; item: string; supplier: string; period: string; date: string; month: string; from: string; to: string; status?: string };
  items: { id: string; name: string }[];
  allowAll?: boolean;
  showSupplier?: boolean;
  showStatus?: boolean;
}) {
  const [period, setPeriod] = useState(values.period || (allowAll ? "all" : "monthly"));
  const sel = "mt-1 h-10 w-full rounded-lg border border-line bg-white px-2 text-sm text-ink";
  const lbl = "text-xs font-semibold text-muted";
  const active = [values.q, values.item, values.supplier, values.period && values.period !== "all" ? "p" : "", values.status && values.status !== "active" ? "s" : ""].filter(Boolean).length;
  return (
    <FilterPanel active={active}>
      <form action={action} role="search" aria-label="Purchase filters" className="mb-5 grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-3 lg:grid-cols-6 print:hidden">
        <label className={lbl}>
          Search
          <input name="q" defaultValue={values.q} placeholder="BP-000012, item, supplier" className={sel} />
        </label>
        <label className={lbl}>
          Item
          <select name="item" defaultValue={values.item} className={sel}>
            <option value="">All items</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </label>
        {showSupplier && (
          <label className={lbl}>
            Supplier / Mandi
            <input name="supplier" defaultValue={values.supplier} className={sel} />
          </label>
        )}
        <label className={lbl}>
          Period
          <select name="period" value={period} onChange={(e) => setPeriod(e.target.value)} className={sel}>
            {allowAll && <option value="all">All time</option>}
            {REPORT_PERIODS.map((p) => (
              <option key={p} value={p}>
                {PERIOD_LABEL[p]}
              </option>
            ))}
          </select>
        </label>
        {(period === "date" || period === "weekly") && (
          <label className={lbl}>
            {period === "weekly" ? "Week ending on" : "Date"}
            <input type="date" name="date" defaultValue={values.date} className={sel} required />
          </label>
        )}
        {period === "monthly" && (
          <label className={lbl}>
            Month
            <input type="month" name="month" defaultValue={values.month} className={sel} required />
          </label>
        )}
        {period === "custom" && (
          <>
            <label className={lbl}>
              From
              <input type="date" name="from" defaultValue={values.from} className={sel} required />
            </label>
            <label className={lbl}>
              To
              <input type="date" name="to" defaultValue={values.to} className={sel} required />
            </label>
          </>
        )}
        {showStatus && (
          <label className={lbl}>
            Status
            <select name="status" defaultValue={values.status || "active"} className={sel}>
              <option value="active">Valid purchases</option>
              <option value="voided">Cancelled only</option>
              <option value="all">All</option>
            </select>
          </label>
        )}
        <div className="flex items-end gap-2">
          <button type="submit" className="h-10 flex-1 rounded-lg bg-navy-900 px-4 text-sm font-semibold text-white">
            Apply
          </button>
          <Link href={action} className="flex h-10 items-center rounded-lg border border-line px-3 text-sm font-semibold">
            Clear
          </Link>
        </div>
      </form>
    </FilterPanel>
  );
}
