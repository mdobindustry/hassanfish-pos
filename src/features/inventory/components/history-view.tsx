import Link from "next/link";
import { db } from "@/lib/db/client";
import { qs, pageParam, type RawSearchParams } from "@/lib/search-params";
import { listMovements, MOVEMENT_LABEL } from "@/features/inventory/queries";
import { reportParams } from "@/features/inventory/params";
import { MovementsTable } from "./movements-table";
import { StockFilters } from "./stock-filters";

/** Movement history with filters; `branchIds` limits what the viewer may see (null = all). */
export async function HistoryView({ sp, basePath, branchIds, branches }: { sp: RawSearchParams; basePath: string; branchIds: string[] | null; branches?: { id: string; name: string }[] }) {
  const { v, range } = reportParams(sp);
  const page = pageParam(sp);
  const branchId = branches && v.branch && v.branch !== "all" && branches.some((b) => b.id === v.branch) ? v.branch : undefined;
  const [{ rows, total, pageSize }, categories] = await Promise.all([
    listMovements({ branchIds, branchId, type: v.type, q: v.q, categoryId: v.category, from: range.from, to: range.to, page }),
    db.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const keep = { ...v, page };
  return (
    <>
      <StockFilters
        values={{ ...v, branch: branchId ?? "all" }}
        categories={categories}
        branches={branches ? [{ id: "all", name: "All branches" }, ...branches] : undefined}
        extra={{ name: "type", label: "Movement", options: Object.entries(MOVEMENT_LABEL).map(([value, label]) => ({ value, label })) }}
      />
      <p className="mb-2 text-sm text-muted">{total} movement(s) · {range.label}</p>
      <MovementsTable rows={rows} showBranch={!!branches && !branchId} />
      {total > pageSize && (
        <nav className="mt-4 flex justify-between text-sm" aria-label="Pagination">
          {page > 1 ? <Link href={`${basePath}${qs({ ...keep, page: page - 1 })}`} className="font-semibold">← Newer</Link> : <span />}
          {page * pageSize < total ? <Link href={`${basePath}${qs({ ...keep, page: page + 1 })}`} className="font-semibold">Older →</Link> : <span />}
        </nav>
      )}
    </>
  );
}
