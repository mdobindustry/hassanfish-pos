"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { assignStockAction } from "@/features/inventory/actions";
import { entryUnits, stockQty } from "@/features/inventory/units";
import type { StockItem } from "@/features/inventory/queries";

type Entry = { qty: string; unit: string };

/** Admin: pick a branch, type quantities for any items, assign them in one numbered transfer. */
export function AssignForm({ branches, items, stock, initialBranch }: { branches: { id: string; name: string }[]; items: StockItem[]; stock: Record<string, Record<string, { qty: string }>>; initialBranch?: string }) {
  const [branchId, setBranchId] = useState(initialBranch && branches.some((b) => b.id === initialBranch) ? initialBranch : (branches[0]?.id ?? ""));
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [search, setSearch] = useState("");
  const [note, setNote] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [msg, setMsg] = useState<{ text: string; error?: boolean; link?: string } | null>(null);
  const [pending, start] = useTransition();

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return s ? items.filter((i) => i.name.toLowerCase().includes(s) || i.code.toLowerCase().includes(s) || i.category.toLowerCase().includes(s)) : items;
  }, [items, search]);
  const groups = useMemo(() => {
    const m = new Map<string, StockItem[]>();
    for (const i of shown) m.set(i.category, [...(m.get(i.category) ?? []), i]);
    return [...m.entries()];
  }, [shown]);
  const filled = Object.entries(entries).filter(([, e]) => e.qty.trim() && Number(e.qty) > 0);
  const branchName = branches.find((b) => b.id === branchId)?.name ?? "";

  const set = (k: string, patch: Partial<Entry>, item: StockItem) => setEntries((x) => ({ ...x, [k]: { qty: x[k]?.qty ?? "", unit: x[k]?.unit ?? entryUnits(item.unit, item.unitLabel)[0].key, ...patch } }));

  const submit = () =>
    start(async () => {
      setMsg(null);
      const byKey = new Map(items.map((i) => [i.key, i]));
      const lines = filled.map(([k, e]) => ({ productId: byKey.get(k)!.productId, variantId: byKey.get(k)!.variantId, quantity: e.qty.trim(), entryUnit: e.unit }));
      let r;
      try {
        r = await assignStockAction({ idempotencyKey: key, branchId, note: note.trim() || undefined, lines });
      } catch {
        setMsg({ text: "Not saved — no answer from the server. Check the internet and press Assign again (it will not be added twice).", error: true });
        return;
      }
      if (!r.ok) {
        setMsg({ text: r.error, error: true });
        return;
      }
      setMsg({ text: `${r.transfer.transferNo}: ${r.transfer.items} item(s) assigned to ${branchName}.`, link: `/transfers/${r.transfer.id}` });
      setEntries({});
      setNote("");
      setKey(crypto.randomUUID());
    });

  const field = "h-10 rounded-lg border border-line bg-white px-2 text-sm";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-4"
    >
      <div className="grid gap-3 rounded-2xl border border-line bg-white p-4 sm:grid-cols-[1fr_1fr_2fr]">
        <label className="text-sm font-semibold">
          Branch
          <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className={`${field} mt-1 block w-full`}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold">
          Find item
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, code or category" className={`${field} mt-1 block w-full`} />
        </label>
        <label className="text-sm font-semibold">
          Note <span className="font-normal text-muted">(optional, e.g. supplier, vehicle, invoice no.)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} className={`${field} mt-1 block w-full`} />
        </label>
      </div>

      {groups.map(([cat, list]) => (
        <section key={cat} aria-label={cat} className="overflow-hidden rounded-2xl border border-line bg-white">
          <h2 className="bg-offwhite px-4 py-2 text-xs font-bold tracking-wider text-muted uppercase">{cat}</h2>
          <ul className="divide-y divide-line">
            {list.map((i) => {
              const units = entryUnits(i.unit, i.unitLabel);
              const e = entries[i.key];
              const cur = stock[branchId]?.[i.key]?.qty;
              return (
                <li key={i.key} className="grid items-center gap-2 px-4 py-2 sm:grid-cols-[1fr_auto]">
                  <div className="min-w-0">
                    <p className="font-semibold">{i.name}</p>
                    <p className="text-xs text-muted">
                      {i.code} · at {branchName}: <span className={cur && Number(cur) <= 0 ? "font-semibold text-brand-red" : ""}>{cur ? stockQty(cur, i.unit, i.unitLabel) : "none yet"}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      aria-label={`Quantity of ${i.name}`}
                      inputMode="decimal"
                      value={e?.qty ?? ""}
                      onChange={(ev) => set(i.key, { qty: ev.target.value.replace(/[^\d.]/g, "") }, i)}
                      placeholder="0"
                      className={`${field} w-28 text-end text-base font-bold tabular-nums ${e?.qty ? "border-navy-700 bg-navy-100/40" : ""}`}
                    />
                    {units.length > 1 ? (
                      <select aria-label={`Unit for ${i.name}`} value={e?.unit ?? units[0].key} onChange={(ev) => set(i.key, { unit: ev.target.value }, i)} className={`${field} w-20`}>
                        {units.map((u) => (
                          <option key={u.key} value={u.key}>
                            {u.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="w-20 text-sm text-muted">{units[0].label}</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {groups.length === 0 && <p className="rounded-2xl border border-line bg-white p-6 text-center text-sm text-muted">No items match. Add products in Products first.</p>}

      <div className="sticky bottom-0 z-10 -mx-4 border-t border-line bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
        {msg && (
          <p role={msg.error ? "alert" : "status"} className={`mb-2 rounded-lg px-3 py-2 text-sm font-semibold ${msg.error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
            {msg.text}{" "}
            {msg.link && (
              <Link href={msg.link} className="underline">
                View / print transfer note
              </Link>
            )}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">{filled.length} item(s) to assign to <span className="font-semibold text-ink">{branchName}</span></p>
          <button type="submit" disabled={pending || filled.length === 0 || !branchId} className="h-12 rounded-xl bg-brand-red px-6 font-bold text-white disabled:opacity-40">
            {pending ? "Saving…" : "Assign stock"}
          </button>
        </div>
      </div>
    </form>
  );
}
