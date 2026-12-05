"use client";

import { useMemo, useState } from "react";
import { saveBranchPricesAction } from "@/features/catalog/actions";
import { ActionForm } from "@/components/ui/action-form";
import { btn, inputClass } from "@/components/ui";

export type PriceRow = { productId: string; variantKey: string; label: string; category: string; unit: string; basePrice: string | null; price: string; isAvailable: boolean };

export function BranchPricesForm({ branchId, rows: initial }: { branchId: string; rows: PriceRow[] }) {
  const [rows, setRows] = useState(initial);
  const [q, setQ] = useState("");
  const update = (i: number, patch: Partial<PriceRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const visible = useMemo(() => rows.map((r, i) => ({ r, i })).filter(({ r }) => !q || r.label.toLowerCase().includes(q.toLowerCase())), [rows, q]);
  const payload = JSON.stringify({ branchId, rows: rows.map(({ productId, variantKey, price, isAvailable }) => ({ productId, variantKey, price, isAvailable })) });
  return (
    <ActionForm action={saveBranchPricesAction} className="space-y-4">
      {({ pending }) => (
        <>
          <input type="hidden" name="payload" value={payload} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product" aria-label="Search product" className={`${inputClass} sm:max-w-xs`} />
            <button type="submit" disabled={pending} className={btn("primary")}>{pending ? "Saving…" : "Save prices"}</button>
          </div>
          <div className="rtable-wrap overflow-x-auto rounded-2xl border border-line bg-white shadow-[var(--shadow-card)]">
            <table className="rtable w-full min-w-[640px] text-sm">
              <thead className="border-b border-line bg-offwhite text-left text-xs font-semibold tracking-wide text-muted uppercase">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3 text-end">Catalogue price</th>
                  <th className="w-40 px-4 py-3">This branch (Rs)</th>
                  <th className="px-4 py-3 text-center">Available</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visible.map(({ r, i }) => (
                  <tr key={`${r.productId}|${r.variantKey}`} className={r.isAvailable ? "" : "bg-red-50/40"}>
                    <td className="px-4 py-2 font-medium">{r.label}</td>
                    <td className="px-4 py-2 text-muted">{r.category}</td>
                    <td className="px-4 py-2 text-end tabular-nums text-muted">{r.basePrice ? `${r.basePrice} / ${r.unit}` : "At till"}</td>
                    <td className="px-4 py-2">
                      <input aria-label={`Price for ${r.label}`} className={inputClass} inputMode="decimal" placeholder="Same" value={r.price} onChange={(e) => update(i, { price: e.target.value })} />
                    </td>
                    <td className="px-4 py-2 text-center">
                      <input aria-label={`${r.label} available`} type="checkbox" className="size-5 accent-brand-red" checked={r.isAvailable} onChange={(e) => update(i, { isAvailable: e.target.checked })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <p className="p-8 text-center text-sm text-muted">No products yet.</p>}
          </div>
        </>
      )}
    </ActionForm>
  );
}
