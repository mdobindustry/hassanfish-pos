import Link from "next/link";
import { Badge, Table, td, th } from "@/components/ui";
import { byCategory, type StockRow, type StockStatus } from "@/features/inventory/report";
import { stockQty, unitText } from "@/features/inventory/units";

export const STATUS_LABEL: Record<StockStatus, string> = { OK: "In stock", LOW: "Running low", OUT: "Out of stock", SHORT: "Sold more than received" };
export const STATUS_TONE = { OK: "green", LOW: "amber", OUT: "red", SHORT: "red" } as const;

const q = (r: Pick<StockRow, "unit" | "unitLabel">, v: StockRow["current"]) => stockQty(v.toString(), r.unit, r.unitLabel);

function Card({ label, value, tone = "" }: { label: string; value: string | number; tone?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</p>
      <p className={`mt-1 text-2xl font-extrabold tabular-nums ${tone || "text-navy-900"}`}>{value}</p>
    </div>
  );
}

/**
 * Stock position of one branch: received (first + additional), sold, returns/corrections, remaining.
 * With a period: opening and closing for that period; "Now" is always today's stock.
 */
export function StockReportView({ rows, period, hasPeriod, itemHref }: { rows: StockRow[]; period: string; hasPeriod: boolean; itemHref?: (r: StockRow) => string }) {
  const low = rows.filter((r) => r.status === "LOW");
  const out = rows.filter((r) => r.status === "OUT" || r.status === "SHORT");
  const cats = byCategory(rows);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card label="Items stocked" value={rows.length} />
        <Card label="In stock" value={rows.filter((r) => r.status === "OK").length} tone="text-emerald-700" />
        <Card label="Running low" value={low.length} tone={low.length ? "text-amber-700" : ""} />
        <Card label="Out / short" value={out.length} tone={out.length ? "text-brand-red" : ""} />
      </div>

      {(low.length > 0 || out.length > 0) && (
        <section aria-labelledby="attention-h" className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
          <h2 id="attention-h" className="text-sm font-bold text-amber-900">Needs stock</h2>
          <ul className="mt-2 flex flex-wrap gap-2 text-sm">
            {[...out, ...low].map((r) => (
              <li key={`${r.branchId}${r.key}`} className="rounded-full bg-white px-3 py-1 ring-1 ring-amber-200">
                <span className="font-semibold">{r.name}</span> · <span className={r.current.lessThanOrEqualTo(0) ? "font-bold text-brand-red" : "text-amber-800"}>{q(r, r.current)} left</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="items-h">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h2 id="items-h" className="text-lg font-bold text-navy-900">Product-wise stock</h2>
          <p className="text-xs text-muted">{period}</p>
        </div>
        <Table
          head={
            <tr>
              <th className={th}>Item</th>
              {hasPeriod && <th className={`${th} text-end`}>Opening</th>}
              <th className={`${th} text-end`}>Received</th>
              <th className={`${th} text-end`}>Sold</th>
              <th className={`${th} text-end`}>Returns / corrections</th>
              <th className={`${th} text-end`}>{hasPeriod ? "Closing" : "Remaining"}</th>
              {hasPeriod && <th className={`${th} text-end`}>Now</th>}
              <th className={th}>Status</th>
            </tr>
          }
          empty={rows.length === 0 ? <p className="p-8 text-center text-sm text-muted">No stock yet. Stock appears here once the admin assigns it to this branch.</p> : undefined}
        >
          {rows.map((r) => {
            const other = r.returned.plus(r.adjusted);
            return (
              <tr key={`${r.branchId}${r.key}`} className="hover:bg-offwhite">
                <td className={td}>
                  {itemHref ? (
                    <Link href={itemHref(r)} className="font-semibold text-navy-900 hover:underline">{r.name}</Link>
                  ) : (
                    <span className="font-semibold">{r.name}</span>
                  )}
                  <span className="block text-xs text-muted">{r.category} · {r.code}</span>
                </td>
                {hasPeriod && <td className={`${td} text-end tabular-nums`}>{q(r, r.opening)}</td>}
                <td className={`${td} text-end tabular-nums`}>
                  {q(r, r.received)}
                  {r.additional.greaterThan(0) && r.initial.greaterThan(0) && (
                    <span className="block text-xs text-muted">first {q(r, r.initial)} + {q(r, r.additional)} more</span>
                  )}
                </td>
                <td className={`${td} text-end tabular-nums`}>{q(r, r.sold)}</td>
                <td className={`${td} text-end tabular-nums text-muted`}>
                  {other.isZero() ? "—" : `${other.greaterThan(0) ? "+" : ""}${q(r, other)}`}
                </td>
                <td className={`${td} text-end text-base font-extrabold tabular-nums ${r.closing.lessThan(0) ? "text-brand-red" : "text-navy-900"}`}>{q(r, r.closing)}</td>
                {hasPeriod && <td className={`${td} text-end tabular-nums ${r.current.lessThan(0) ? "text-brand-red" : ""}`}>{q(r, r.current)}</td>}
                <td className={td}>
                  <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                  {r.reorderLevel && <span className="block text-xs text-muted">low at {q(r, r.reorderLevel)}</span>}
                </td>
              </tr>
            );
          })}
        </Table>
      </section>

      {cats.length > 0 && (
        <section aria-labelledby="cat-h">
          <h2 id="cat-h" className="mb-2 text-lg font-bold text-navy-900">Category-wise stock</h2>
          <Table
            head={
              <tr>
                <th className={th}>Category</th>
                <th className={`${th} text-end`}>Items</th>
                <th className={`${th} text-end`}>Received</th>
                <th className={`${th} text-end`}>Sold</th>
                <th className={`${th} text-end`}>{hasPeriod ? "Closing" : "Remaining"}</th>
                <th className={`${th} text-end`}>Need stock</th>
              </tr>
            }
          >
            {cats.map((c) => (
              <tr key={`${c.category}${c.unit}${c.unitLabel}`}>
                <td className={`${td} font-semibold`}>
                  {c.category}
                  {cats.filter((o) => o.category === c.category).length > 1 && <span className="ms-1 text-xs font-normal text-slate-500">({unitText(c.unit, c.unitLabel)})</span>}
                </td>
                <td className={`${td} text-end`}>{c.items}</td>
                <td className={`${td} text-end tabular-nums`}>{stockQty(c.received.toString(), c.unit, c.unitLabel)}</td>
                <td className={`${td} text-end tabular-nums`}>{stockQty(c.sold.toString(), c.unit, c.unitLabel)}</td>
                <td className={`${td} text-end font-bold tabular-nums`}>{stockQty(c.closing.toString(), c.unit, c.unitLabel)}</td>
                <td className={`${td} text-end ${c.low ? "font-bold text-amber-700" : "text-muted"}`}>{c.low || "—"}</td>
              </tr>
            ))}
          </Table>
          <p className="mt-1 text-xs text-muted">Kilograms, pieces and packets are totalled separately.</p>
        </section>
      )}
    </div>
  );
}
