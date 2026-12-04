"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { returnItemsAction, voidSaleAction } from "@/features/inventory/actions";
import { formatRs } from "@/lib/calculations/money";

type Item = { id: string; name: string; unit: string; sold: string; remaining: string; allowDecimal: boolean };

/** Manager/admin on a bill: cancel the whole invoice, or take items back. Both put the stock back in the branch. */
export function SaleStockActions({ saleId, receiptNo, canVoid, canReturn, items }: { saleId: string; receiptNo: string; canVoid: boolean; canReturn: boolean; items: Item[] }) {
  const router = useRouter();
  const [mode, setMode] = useState<"void" | "return" | null>(null);
  const [reason, setReason] = useState("");
  const [qty, setQty] = useState<Record<string, string>>({});
  const [method, setMethod] = useState("CASH");
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, start] = useTransition();
  if (!canVoid && !canReturn) return null;
  const left = items.filter((i) => Number(i.remaining) > 0);

  const run = () =>
    start(async () => {
      setMsg(null);
      const r =
        mode === "void"
          ? await voidSaleAction(saleId, reason)
          : await returnItemsAction({ saleId, reason, method, lines: Object.entries(qty).filter(([, q]) => q && Number(q) > 0).map(([saleItemId, quantity]) => ({ saleItemId, quantity })) });
      if (!r.ok) return setMsg({ text: r.error, error: true });
      setMsg({ text: mode === "void" ? `Invoice ${receiptNo} cancelled. The items are back in stock.` : `Return saved. Refund ${formatRs("refund" in r ? String(r.refund) : "0")}. The items are back in stock.` });
      setMode(null);
      setReason("");
      setQty({});
      router.refresh();
    });

  const field = "h-10 rounded-lg border border-line bg-white px-3";
  return (
    <section aria-label="Cancel or return" className="mx-auto mt-4 max-w-md rounded-2xl border border-line bg-white p-4 print:hidden">
      {msg && (
        <p role={msg.error ? "alert" : "status"} className={`mb-3 rounded-lg px-3 py-2 text-sm font-semibold ${msg.error ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"}`}>
          {msg.text}
        </p>
      )}
      {mode === null && (
        <div className="grid grid-cols-2 gap-2">
          {canReturn && left.length > 0 && (
            <button type="button" onClick={() => setMode("return")} className="h-11 rounded-xl border border-navy-900 font-semibold text-navy-900">
              Return items
            </button>
          )}
          {canVoid && (
            <button type="button" onClick={() => setMode("void")} className="h-11 rounded-xl border border-brand-red/40 font-semibold text-brand-red hover:bg-red-50">
              Cancel invoice
            </button>
          )}
        </div>
      )}
      {mode && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
          className="space-y-3"
        >
          <h2 className="font-bold text-navy-900">{mode === "void" ? `Cancel invoice ${receiptNo}` : `Return items from ${receiptNo}`}</h2>
          {mode === "void" ? (
            <p className="text-sm text-muted">The whole bill stops counting as a sale and every item goes back into this branch&apos;s stock.</p>
          ) : (
            <>
              <ul className="divide-y divide-line rounded-lg border border-line">
                {left.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span>
                      <span className="font-semibold">{i.name}</span>
                      <span className="block text-xs text-muted">sold {i.sold} {i.unit} · can return {i.remaining}</span>
                    </span>
                    <input
                      aria-label={`Return quantity of ${i.name}`}
                      inputMode="decimal"
                      value={qty[i.id] ?? ""}
                      onChange={(e) => setQty((x) => ({ ...x, [i.id]: e.target.value.replace(i.allowDecimal ? /[^\d.]/g : /\D/g, "") }))}
                      placeholder="0"
                      className={`${field} w-24 text-end font-bold`}
                    />
                  </li>
                ))}
              </ul>
              <label className="block text-sm font-semibold">
                Refund paid by
                <select value={method} onChange={(e) => setMethod(e.target.value)} className={`${field} mt-1 block w-full`}>
                  <option value="CASH">Cash</option>
                  <option value="MOBILE_WALLET">JazzCash / Easypaisa</option>
                  <option value="BANK_TRANSFER">Bank transfer</option>
                  <option value="CARD">Card</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
            </>
          )}
          <label className="block text-sm font-semibold">
            Reason <span className="font-normal text-muted">(required)</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} className={`${field} mt-1 block w-full`} />
          </label>
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button type="button" onClick={() => setMode(null)} className="h-11 rounded-xl border border-line px-4 font-semibold">
              Back
            </button>
            <button type="submit" disabled={pending || reason.trim().length < 3} className={`h-11 rounded-xl font-bold text-white disabled:opacity-40 ${mode === "void" ? "bg-brand-red" : "bg-navy-900"}`}>
              {pending ? "Saving…" : mode === "void" ? "Cancel invoice" : "Save return"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
