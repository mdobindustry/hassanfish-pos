"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { btn } from "@/components/ui";
import { d } from "@/lib/calculations/money";
import { stockQty, unitText } from "@/features/inventory/units";
import type { StockItem } from "@/features/inventory/queries";
import { issueRawAction } from "../actions";
import { BULK_UNIT_LABEL, BULK_UNIT_SHORT, baseUnitOf, bulkQty, rawStockText, toBase, unitsLike, type BulkUnitKey } from "../units";

const field = "mt-1 block h-11 w-full rounded-lg border border-line bg-white px-3 text-base sm:h-10 sm:text-sm";

/** Take raw stock out for processing, or turn it into ready stock at a branch (output may differ from input). */
export function IssueForm({
  items,
  branches,
  products,
  now,
  initialItem,
}: {
  items: { id: string; name: string; unit: BulkUnitKey; available: string }[];
  branches: { id: string; name: string }[];
  products: StockItem[];
  now: string;
  initialItem?: string;
}) {
  const router = useRouter();
  const [itemId, setItemId] = useState(initialItem && items.some((i) => i.id === initialItem) ? initialItem : (items[0]?.id ?? ""));
  const item = items.find((i) => i.id === itemId);
  const [unit, setUnit] = useState<BulkUnitKey>(item?.unit ?? "KG");
  const [qty, setQty] = useState("");
  const [issuedAt, setIssuedAt] = useState(now);
  const [destination, setDestination] = useState<"PROCESSING" | "BRANCH">("BRANCH");
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [product, setProduct] = useState("");
  const [output, setOutput] = useState("");
  const [notes, setNotes] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ text: string; error?: boolean; link?: string } | null>(null);
  const [pending, start] = useTransition();

  const pickItem = (id: string) => {
    setItemId(id);
    const it = items.find((i) => i.id === id);
    if (it) setUnit(it.unit);
  };
  const qn = /^\d+(\.\d+)?$/.test(qty) ? qty : "0";
  const base = toBase(qn, unit);
  const left = item ? d(item.available).minus(base) : d(0);
  const prod = products.find((p) => p.key === product);

  const submit = () =>
    start(async () => {
      setMsg(null);
      setErrors({});
      let r;
      try {
        r = await issueRawAction({ idempotencyKey: key, itemId, issuedAt, quantity: qty, unit, destination, branchId: destination === "BRANCH" ? branchId : undefined, product: destination === "BRANCH" ? product : undefined, outputQuantity: output.trim() || undefined, notes });
      } catch {
        setMsg({ text: "Not saved — no answer from the server. Check the internet and press Save again (it will not be saved twice).", error: true });
        return;
      }
      if (!r.ok) {
        setErrors(("fieldErrors" in r && (r.fieldErrors as Record<string, string>)) || {});
        setMsg({ text: r.error, error: true });
        return;
      }
      setMsg({
        text: `${r.number} saved${r.duplicate ? " (already saved — not added twice)" : ""}: ${qty} ${BULK_UNIT_SHORT[unit]} of ${item?.name} issued.${destination === "BRANCH" && prod ? ` ${output} ${unitText(prod.unit, prod.unitLabel)} ${prod.name} added to ${branches.find((b) => b.id === branchId)?.name}.` : ""}`,
        link: `/admin/purchases/issues/${r.id}`,
      });
      setQty("");
      setOutput("");
      setNotes("");
      setKey(crypto.randomUUID());
      router.refresh();
    });

  const err = (k: string) => errors[k] && <span className="mt-1 block text-xs font-semibold text-brand-red">{errors[k]}</span>;
  if (items.length === 0)
    return (
      <p className="rounded-2xl border border-line bg-white p-6 text-sm text-muted">
        No raw stock yet. <Link href="/admin/purchases/new" className="font-semibold text-navy-900 underline">Record a bulk purchase</Link> first.
      </p>
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-4"
      data-testid="issue-form"
    >
      <div className="grid gap-4 rounded-2xl border border-line bg-white p-4 sm:grid-cols-2">
        <label className="text-sm font-semibold sm:col-span-2">
          Raw item
          <select value={itemId} onChange={(e) => pickItem(e.target.value)} className={field} name="itemId">
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} — available {rawStockText(i.available, i.unit)}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label className="text-sm font-semibold">
            Quantity issued <span className="text-brand-red">*</span>
            <input value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" required placeholder="5" className={`${field} text-end font-bold tabular-nums`} name="quantity" />
            {err("quantity")}
          </label>
          <label className="text-sm font-semibold">
            Unit
            <select value={unit} onChange={(e) => setUnit(e.target.value as BulkUnitKey)} className={field} name="unit">
              {unitsLike(item?.unit ?? "KG").map((u) => (
                <option key={u} value={u}>
                  {BULK_UNIT_LABEL[u]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="text-sm font-semibold">
          Date & time
          <input type="datetime-local" value={issuedAt} max={now} onChange={(e) => setIssuedAt(e.target.value)} className={field} name="issuedAt" />
        </label>
        {item && (
          <p className={`rounded-lg px-3 py-2 text-sm sm:col-span-2 ${left.isNegative() ? "bg-red-50 font-semibold text-red-800" : "bg-offwhite text-ink"}`} data-testid="issue-remaining">
            Raw stock now {rawStockText(item.available, item.unit)} → after this issue{" "}
            <b>{left.isNegative() ? `short by ${bulkQty(left.abs(), baseUnitOf(item.unit))}` : rawStockText(left, item.unit)}</b>
          </p>
        )}

        <fieldset className="sm:col-span-2">
          <legend className="text-sm font-semibold">Where does it go?</legend>
          <div className="mt-1 grid gap-2 sm:grid-cols-2">
            {(
              [
                ["BRANCH", "Ready stock at a branch", "Cleaned / cut stock is added to the branch's sellable stock."],
                ["PROCESSING", "Processing / cleaning only", "Raw stock goes out; ready stock is not added now."],
              ] as const
            ).map(([k, label, hint]) => (
              <label key={k} className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm ${destination === k ? "border-navy-700 bg-navy-100/40" : "border-line bg-white"}`}>
                <input type="radio" name="destination" value={k} checked={destination === k} onChange={() => setDestination(k)} className="mt-1 size-4" />
                <span>
                  <span className="font-semibold">{label}</span>
                  <span className="block text-xs text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {destination === "BRANCH" && (
          <>
            <label className="text-sm font-semibold">
              Branch <span className="text-brand-red">*</span>
              <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className={field} name="branchId">
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              {err("branchId")}
            </label>
            <label className="text-sm font-semibold">
              Ready item (product) <span className="text-brand-red">*</span>
              <select value={product} onChange={(e) => setProduct(e.target.value)} className={field} name="product">
                <option value="">Choose…</option>
                {products.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name} ({unitText(p.unit, p.unitLabel) || "units"})
                  </option>
                ))}
              </select>
              {err("product")}
            </label>
          </>
        )}
        <label className="text-sm font-semibold">
          {destination === "BRANCH" ? "Ready quantity received" : "Output quantity"}{" "}
          {destination === "BRANCH" ? <span className="text-brand-red">*</span> : <span className="font-normal text-muted">(optional)</span>}
          <span className="mt-1 flex items-center gap-2">
            <input value={output} onChange={(e) => setOutput(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder={prod ? "e.g. 160" : "0"} className={`${field} mt-0 text-end font-bold tabular-nums`} name="outputQuantity" />
            <span className="text-sm text-muted">{prod ? unitText(prod.unit, prod.unitLabel) : ""}</span>
          </span>
          <span className="mt-1 block text-xs font-normal text-muted">After cleaning / cutting the weight is usually less than what was issued. Enter what you actually got.</span>
          {prod && output && <span className="mt-1 block text-xs font-normal text-muted">Branch stock will go up by {stockQty(output, prod.unit, prod.unitLabel)}.</span>}
          {err("outputQuantity")}
        </label>
        <label className="text-sm font-semibold">
          Notes <span className="font-normal text-muted">(optional — who took it, vehicle…)</span>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} className={field} name="notes" />
        </label>
      </div>

      {msg && (
        <div role={msg.error ? "alert" : "status"} className={`rounded-lg px-4 py-3 text-sm font-semibold ${msg.error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
          {msg.text}{" "}
          {msg.link && (
            <Link href={msg.link} className="underline">
              Open
            </Link>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending || !itemId} className={btn("primary", "min-w-40")} data-testid="save-issue">
          {pending ? "Saving…" : "Save issue"}
        </button>
        <Link href="/admin/purchases" className={btn("outline")}>
          Back
        </Link>
      </div>
    </form>
  );
}
