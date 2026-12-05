import { FilterPanel } from "@/components/ui/filter-panel";

/** GET form for stock reports: branch (admin), period, category, search. */
export function StockFilters({
  values,
  categories,
  branches,
  extra,
}: {
  values: { branch?: string; period?: string; from?: string; to?: string; category?: string; q?: string; type?: string };
  categories: { id: string; name: string }[];
  branches?: { id: string; name: string }[];
  extra?: { name: string; label: string; options: { value: string; label: string }[] };
}) {
  const sel = "mt-1 h-10 w-full rounded-lg border border-line bg-white px-2 text-sm text-ink";
  const lbl = "text-xs font-semibold text-muted";
  return (
    <FilterPanel>
    <form role="search" aria-label="Report filters" className="mb-5 grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-3 lg:grid-cols-[repeat(6,minmax(0,1fr))_auto] print:hidden">
      {branches && (
        <label className={lbl}>
          Branch
          <select name="branch" defaultValue={values.branch ?? ""} className={sel}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={lbl}>
        Period
        <select name="period" defaultValue={values.period ?? ""} className={sel}>
          <option value="">All time</option>
          <option value="today">Today</option>
          <option value="week">Last 7 days</option>
          <option value="month">This month</option>
          <option value="custom">Dates below</option>
        </select>
      </label>
      <label className={lbl}>
        From
        <input type="date" name="from" defaultValue={values.from} className={sel} />
      </label>
      <label className={lbl}>
        To
        <input type="date" name="to" defaultValue={values.to} className={sel} />
      </label>
      <label className={lbl}>
        Category
        <select name="category" defaultValue={values.category ?? ""} className={sel}>
          <option value="">All</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value="none">Uncategorised</option>
        </select>
      </label>
      {extra && (
        <label className={lbl}>
          {extra.label}
          <select name={extra.name} defaultValue={values.type ?? ""} className={sel}>
            <option value="">All</option>
            {extra.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={lbl}>
        Product
        <input name="q" defaultValue={values.q} placeholder="Name or code" className={sel} />
      </label>
      <button className="h-10 self-end rounded-lg bg-navy-900 px-4 text-sm font-semibold text-white">Show</button>
    </form>
    </FilterPanel>
  );
}
