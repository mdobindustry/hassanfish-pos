"use client";

import { FilterPanel } from "@/components/ui/filter-panel";
import { useState } from "react";
import { PERIOD_LABEL, REPORT_PERIODS, type ReportPeriod } from "@/features/reports/period";

/** GET form: report type with only the date fields it needs, branch (if more than one), category and trend grouping. */
export function ReportFilters({
  values,
  branches,
  categories,
}: {
  values: { period: ReportPeriod; date: string; month: string; from: string; to: string; branch: string; category: string; group: string };
  branches: { id: string; name: string }[];
  categories: { id: string; name: string }[];
}) {
  const [period, setPeriod] = useState<ReportPeriod>(values.period);
  const sel = "mt-1 h-10 w-full rounded-lg border border-line bg-white px-2 text-sm text-ink";
  const lbl = "text-xs font-semibold text-muted";
  return (
    <FilterPanel>
    <form role="search" aria-label="Report filters" className="mb-5 grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-3 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto] print:hidden">
      <label className={lbl}>
        Report
        <select name="period" value={period} onChange={(e) => setPeriod(e.target.value as ReportPeriod)} className={sel}>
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
      {branches.length > 1 && (
        <label className={lbl}>
          Branch
          <select name="branch" defaultValue={values.branch} className={sel}>
            <option value="all">All branches (combined)</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={lbl}>
        Product category
        <select name="category" defaultValue={values.category} className={sel}>
          <option value="">All</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value="none">Uncategorised</option>
        </select>
      </label>
      <label className={lbl}>
        Sales trend by
        <select name="group" defaultValue={values.group} className={sel}>
          <option value="">Automatic</option>
          <option value="day">Day</option>
          <option value="week">Week</option>
          <option value="month">Month</option>
        </select>
      </label>
      <button className="h-10 self-end rounded-lg bg-navy-900 px-5 text-sm font-semibold text-white">Generate report</button>
    </form>
    </FilterPanel>
  );
}
