"use client";

import { useState, useTransition } from "react";
import { adjustStockAction, reorderLevelAction } from "@/features/inventory/actions";
import { entryUnits, stockQty } from "@/features/inventory/units";
import type { StockItem } from "@/features/inventory/queries";

const REASONS = ["Damaged / spoiled", "Counting correction", "Wastage while cleaning", "Sent back to supplier / main store", "Found extra while counting"];

/** Admin: correct one item's stock at a branch (with a reason), and set its "running low" level. */
export function AdjustForm({ branches, items, stock, initialBranch }: { branches: { id: string; name: string }[]; items: StockItem[]; stock: Record<string, Record<string, { qty: string; level: string | null }>>; initialBranch?: string }) {
  const [branchId, setBranchId] = useState(initialBranch && branches.some((b) => b.id === initialBranch) ? initialBranch : (branches[0]?.id ?? ""));
  const [itemKey, setItemKey] = useState(items[0]?.key ?? "");
  const [direction, setDirection] = useState<"ADD" | "REMOVE">("REMOVE");
  const [qty, setQty] = useState("");
  const [unit, setUnit] = useState("");
  const [reason, setReason] = useState("");
  const [level, setLevel] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const item = items.find((i) => i.key === itemKey);
  const units = item ? entryUnits(item.unit, item.unitLabel) : [];
  const cur = stock[branchId]?.[itemKey];
  const field = "mt-1 block h-11 w-full rounded-lg border border-line bg-white px-3";

  const save = () =>
    start(async () => {
      if (!item) return;
      setMsg(null);
      const r = await adjustStockAction({ branchId, productId: item.productId, variantId: item.variantId, direction, quantity: qty.trim(), entryUnit: unit || units[0]?.key, reason });
      if (!r.ok) return setMsg({ text: r.error, error: true });
      setMsg({ text: `Saved. ${item.name} now: ${stockQty(r.balance, item.unit, item.unitLabel)}.` });
      setQty("");
      setReason("");
    });
  const saveLevel = () =>
    start(async () => {
      if (!item) return;
      setMsg(null);
      const r = await reorderLevelAction({ branchId, productId: item.productId, variantId: item.variantId, level: level ?? "" });
      setMsg(r.ok ? { text: level ? `Low-stock level saved for ${item.name}.` : `${item.name}: automatic low-stock level (10% of received).` } : { text: r.error, error: true });
    });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-2xl border border-line bg-white p-4 sm:grid-cols-2">
        <label className="text-sm font-semibold">
          Branch
          <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className={field}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold">
          Item
          <select
            value={itemKey}
            onChange={(e) => {
              setItemKey(e.target.value);
              setUnit("");
              setLevel(null);
            }}
            className={field}
          >
            {items.map((i) => (
              <option key={i.key} value={i.key}>
                {i.category} · {i.name}
              </option>
            ))}
          </select>
        </label>
        <p className="text-sm sm:col-span-2">
          Stock now: <span className={`font-bold ${cur && Number(cur.qty) < 0 ? "text-brand-red" : "text-navy-900"}`}>{item ? stockQty(cur?.qty ?? "0", item.unit, item.unitLabel) : "—"}</span>
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        className="space-y-3 rounded-2xl border border-line bg-white p-4"
      >
        <h2 className="font-bold text-navy-900">Correct stock</h2>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Direction">
          {(["REMOVE", "ADD"] as const).map((d) => (
            <button key={d} type="button" role="radio" aria-checked={direction === d} onClick={() => setDirection(d)} className="h-11 rounded-lg border border-line font-semibold aria-checked:border-navy-900 aria-checked:bg-navy-900 aria-checked:text-white">
              {d === "REMOVE" ? "− Remove from stock" : "+ Add to stock"}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <label className="flex-1 text-sm font-semibold">
            Quantity
            <input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ""))} className={`${field} text-end text-lg font-bold`} />
          </label>
          <label className="w-28 text-sm font-semibold">
            Unit
            <select value={unit || units[0]?.key} onChange={(e) => setUnit(e.target.value)} className={field} disabled={units.length < 2}>
              {units.map((u) => (
                <option key={u.key} value={u.key}>
                  {u.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block text-sm font-semibold">
          Reason <span className="font-normal text-muted">(required, saved in the history)</span>
          <input list="adjust-reasons" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} className={field} />
          <datalist id="adjust-reasons">
            {REASONS.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>
        <button type="submit" disabled={pending || !qty || reason.trim().length < 3} className="h-12 w-full rounded-xl bg-navy-900 font-bold text-white disabled:opacity-40">
          {pending ? "Saving…" : "Save correction"}
        </button>
      </form>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveLevel();
        }}
        className="space-y-3 rounded-2xl border border-line bg-white p-4"
      >
        <h2 className="font-bold text-navy-900">Running-low level</h2>
        <p className="text-sm text-muted">The item is marked “Running low” at or below this amount. Leave empty for automatic (10% of what was received).</p>
        <div className="flex gap-2">
          <input aria-label="Low-stock level" inputMode="decimal" value={level ?? cur?.level ?? ""} onChange={(e) => setLevel(e.target.value.replace(/[^\d.]/g, ""))} placeholder="automatic" className={`${field} mt-0 flex-1`} />
          <span className="grid w-20 place-items-center text-sm text-muted">{units[0]?.label}</span>
          <button type="submit" disabled={pending} className="h-11 rounded-lg border border-navy-900 px-4 font-semibold text-navy-900 disabled:opacity-40">
            Save level
          </button>
        </div>
      </form>

      {msg && (
        <p role={msg.error ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-sm font-semibold ${msg.error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
