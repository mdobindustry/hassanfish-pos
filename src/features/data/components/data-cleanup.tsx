"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { btn, inputClass } from "@/components/ui";
import { formatRs } from "@/lib/calculations/money";
import { dateTime } from "@/lib/dates";
import { listRecordsAction, previewCleanupAction, runCleanupAction, type RecordRow } from "../actions";
import type { CleanupInput, CleanupPreview } from "../cleanup";

type Mode = "selected" | "range" | "all";
const CONFIRM: Record<Mode, string> = { selected: "DELETE", range: "DELETE", all: "DELETE ALL DATA" };
const small = "text-xs font-semibold text-muted";

export function DataCleanup({ branches, today, monthAgo }: { branches: { id: string; name: string }[]; today: string; monthAgo: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("selected");
  const [from, setFrom] = useState(monthAgo);
  const [to, setTo] = useState(today);
  const [branchId, setBranchId] = useState("");
  const [q, setQ] = useState("");
  const [incSales, setIncSales] = useState(true);
  const [incDel, setIncDel] = useState(true);
  const [clearStock, setClearStock] = useState(false);
  const [rows, setRows] = useState<RecordRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<{ input: CleanupInput; p: CleanupPreview } | null>(null);
  const [backupTaken, setBackupTaken] = useState(false);
  const [understand, setUnderstand] = useState(false);
  const [text, setText] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const reset = () => {
    setPreview(null);
    setBackupTaken(false);
    setUnderstand(false);
    setText("");
    setPassword("");
    setError(null);
  };
  const switchMode = (m: Mode) => {
    setMode(m);
    reset();
    setDone(null);
  };

  const load = () =>
    start(async () => {
      reset();
      const r = await listRecordsAction({ from, to, branchId: branchId || null, q });
      if (!r.ok) return setError(r.error);
      setRows(r.rows);
      setMore(r.more);
      setPicked(new Set());
    });

  const input = (): CleanupInput =>
    mode === "selected"
      ? { mode, saleIds: (rows ?? []).filter((r) => r.kind === "sale" && picked.has(r.id)).map((r) => r.id), deliveryIds: (rows ?? []).filter((r) => r.kind === "delivery" && picked.has(r.id)).map((r) => r.id) }
      : mode === "range"
        ? { mode, from, to, branchId: branchId || null, sales: incSales, deliveries: incDel }
        : { mode, clearStockHistory: clearStock };

  const doPreview = () =>
    start(async () => {
      reset();
      setDone(null);
      const i = input();
      const r = await previewCleanupAction(i);
      if (!r.ok) return setError(r.error);
      setPreview({ input: i, p: r.preview });
    });

  const doDelete = () =>
    start(async () => {
      if (!preview) return;
      setError(null);
      const r = await runCleanupAction(preview.input, { text, password, backupTaken, expectSales: preview.p.sales, expectDeliveries: preview.p.deliveries });
      if (!r.ok) return setError(r.error);
      setDone(`Deleted ${r.deleted.sales} invoice(s) and ${r.deleted.deliveries} delivery order(s)${r.deleted.stockHistory ? ` and ${r.deleted.stockHistory} stock history row(s)` : ""}. The deletion is recorded in the audit log.`);
      reset();
      setRows(null);
      setPicked(new Set());
      router.refresh();
    });

  const backupHref = mode === "all" ? "/admin/data/backup" : `/admin/data/backup?from=${from}&to=${to}${branchId ? `&branch=${branchId}` : ""}`;
  const allPicked = !!rows?.length && rows.every((r) => picked.has(r.id));
  const nothing = preview && preview.p.sales === 0 && preview.p.deliveries === 0 && preview.p.stockHistory === 0;
  const canDelete = !!preview && !nothing && backupTaken && text.trim() === CONFIRM[mode] && password.length > 0 && (mode !== "all" || understand);

  return (
    <section className="rounded-2xl border border-line bg-white p-4 sm:p-5" aria-labelledby="cleanup-h">
      <h2 id="cleanup-h" className="text-lg font-bold text-navy-900">Delete records</h2>
      <p className="mt-1 text-sm text-muted">Only sales invoices and delivery orders are deleted. Users, branches, products, prices, settings, current stock and the audit log are never touched. Making a report never deletes anything.</p>

      <div role="radiogroup" aria-label="What to delete" className="mt-4 grid gap-2 sm:grid-cols-3">
        {(
          [
            ["selected", "Selected invoices", "Tick the invoices / orders to delete"],
            ["range", "A date range", "Everything between two dates"],
            ["all", "Everything", "All sales and delivery records (full clean-up)"],
          ] as const
        ).map(([m, label, hint]) => (
          <label key={m} className={`cursor-pointer rounded-xl border px-3 py-2 text-sm ${mode === m ? "border-navy-900 bg-navy-100" : "border-line"}`}>
            <input type="radio" name="cleanup-mode" value={m} checked={mode === m} onChange={() => switchMode(m)} className="sr-only" />
            <span className={`font-semibold ${m === "all" ? "text-brand-red" : "text-navy-900"}`}>{label}</span>
            <span className="block text-xs text-muted">{hint}</span>
          </label>
        ))}
      </div>

      {mode !== "all" && (
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className={small}>
            From
            <input type="date" value={from} max={to} onChange={(e) => { setFrom(e.target.value); reset(); }} className={`${inputClass} mt-1`} />
          </label>
          <label className={small}>
            To
            <input type="date" value={to} min={from} onChange={(e) => { setTo(e.target.value); reset(); }} className={`${inputClass} mt-1`} />
          </label>
          <label className={small}>
            Branch
            <select value={branchId} onChange={(e) => { setBranchId(e.target.value); reset(); }} className={`${inputClass} mt-1`}>
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </label>
          {mode === "selected" ? (
            <label className={small}>
              Invoice / order no.
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. LHR-000123" className={`${inputClass} mt-1 font-mono`} />
            </label>
          ) : (
            <fieldset className="flex flex-wrap items-end gap-3 text-sm">
              <legend className={small}>Include</legend>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={incSales} onChange={(e) => { setIncSales(e.target.checked); reset(); }} /> Sales invoices</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={incDel} onChange={(e) => { setIncDel(e.target.checked); reset(); }} /> Delivery orders</label>
            </fieldset>
          )}
        </div>
      )}

      {mode === "selected" && (
        <div className="mt-3">
          <button type="button" onClick={load} disabled={pending} className={btn("secondary")}>Show records</button>
          {rows && (
            <div className="rtable-wrap mt-3 overflow-x-auto rounded-xl border border-line">
              <table className="rtable w-full min-w-[560px] text-sm" data-testid="cleanup-records">
                <thead className="bg-offwhite text-left text-xs text-muted uppercase">
                  <tr>
                    <th className="px-3 py-2" aria-label="Select"><input type="checkbox" aria-label="Select all" checked={allPicked} onChange={() => { setPicked(allPicked ? new Set() : new Set(rows.map((r) => r.id))); reset(); }} /></th>
                    <th className="px-3 py-2">No.</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Branch</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.length === 0 && (
                    <tr><td colSpan={7} className="px-3 py-6 text-center text-muted">No records in these dates.</td></tr>
                  )}
                  {rows.map((r) => (
                    <tr key={r.id} className={picked.has(r.id) ? "bg-brand-red/5" : ""}>
                      <td className="px-3 py-1.5">
                        <input type="checkbox" aria-label={`Select ${r.no}`} checked={picked.has(r.id)} onChange={() => { const s = new Set(picked); if (s.has(r.id)) s.delete(r.id); else s.add(r.id); setPicked(s); reset(); }} />
                      </td>
                      <td className="px-3 py-1.5 font-mono font-semibold">{r.no}</td>
                      <td className="px-3 py-1.5">{r.kind === "sale" ? "Invoice" : "Delivery"}</td>
                      <td className="px-3 py-1.5 whitespace-nowrap text-muted">{dateTime.format(new Date(r.createdAt))}</td>
                      <td className="px-3 py-1.5">{r.branch}</td>
                      <td className="px-3 py-1.5 text-xs">{r.status.replace("_", " ").toLowerCase()}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{formatRs(r.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {more && <p className="px-3 py-2 text-xs text-muted">Showing the first 300. Narrow the dates or search by number.</p>}
            </div>
          )}
        </div>
      )}

      {mode === "all" && (
        <div className="mt-4 space-y-2 rounded-xl border border-brand-red/30 bg-brand-red/5 p-3 text-sm">
          <p className="font-semibold text-brand-red">Full clean-up deletes every sales invoice and delivery order of every branch.</p>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={clearStock} onChange={(e) => { setClearStock(e.target.checked); reset(); }} className="mt-1" />
            <span>Also clear the stock history (movements and transfers). Current stock levels stay as they are.</span>
          </label>
        </div>
      )}

      <div className="mt-4">
        <button type="button" onClick={doPreview} disabled={pending || (mode === "selected" && picked.size === 0)} className={btn("outline")} data-testid="cleanup-preview">
          {mode === "selected" ? `Preview deletion (${picked.size} selected)` : "Preview deletion"}
        </button>
      </div>

      {preview && (
        <div className="mt-4 rounded-xl border-2 border-brand-red/40 p-4" role="region" aria-label="Deletion preview" data-testid="cleanup-summary">
          {nothing ? (
            <p className="text-sm">Nothing matches. Nothing will be deleted.</p>
          ) : (
            <>
              <p className="font-bold text-brand-red">⚠ Warning: this permanently deletes the records below. It cannot be undone.</p>
              <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                <li><b data-testid="del-sales">{preview.p.sales}</b> sales invoice(s) · {formatRs(preview.p.salesValue)} net</li>
                <li><b data-testid="del-deliveries">{preview.p.deliveries}</b> delivery order(s) · {formatRs(preview.p.deliveriesValue)}</li>
                <li>{preview.p.saleItems} invoice line(s), {preview.p.payments} payment(s), {preview.p.refunds} return(s)</li>
                <li>{preview.p.edits} invoice edit record(s)</li>
                {preview.p.first && <li className="sm:col-span-2">From {dateTime.format(new Date(preview.p.first))} to {dateTime.format(new Date(preview.p.last!))}</li>}
                {preview.p.stockHistory > 0 ? (
                  <li className="sm:col-span-2 font-semibold">{preview.p.stockHistory} stock history row(s) will also be cleared.</li>
                ) : (
                  preview.p.linkedMovements > 0 && <li className="sm:col-span-2 text-muted">{preview.p.linkedMovements} stock history row(s) stay, without the link to the deleted record. Current stock does not change.</li>
                )}
              </ul>
              {(preview.p.saleNos.length > 0 || preview.p.orderNos.length > 0) && (
                <details className="mt-2 text-sm" open={preview.p.sales + preview.p.deliveries <= 20}>
                  <summary className="cursor-pointer font-semibold">Record numbers</summary>
                  <p className="mt-1 font-mono text-xs break-words" data-testid="del-numbers">
                    {[...preview.p.saleNos, ...preview.p.orderNos].join(", ")}
                    {preview.p.sales + preview.p.deliveries > preview.p.saleNos.length + preview.p.orderNos.length && " …"}
                  </p>
                </details>
              )}
              <ol className="mt-4 space-y-3 text-sm">
                <li>
                  <span className="font-semibold">1. Download a backup first.</span>{" "}
                  <a href={backupHref} className="font-semibold text-navy-900 underline" download data-testid="backup-link">
                    Download backup (JSON)
                  </a>
                  <label className="mt-1 flex items-center gap-2">
                    <input type="checkbox" checked={backupTaken} onChange={(e) => setBackupTaken(e.target.checked)} /> I have downloaded and kept the backup
                  </label>
                </li>
                {mode === "all" && (
                  <li>
                    <label className="flex items-start gap-2">
                      <input type="checkbox" checked={understand} onChange={(e) => setUnderstand(e.target.checked)} className="mt-1" />
                      <span><span className="font-semibold">2. Extra confirmation:</span> I understand that all sales and delivery records of all branches will be deleted.</span>
                    </label>
                  </li>
                )}
                <li>
                  <label className={small}>
                    {mode === "all" ? "3" : "2"}. Type <span className="font-mono text-brand-red">{CONFIRM[mode]}</span> to confirm
                    <input value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" className={`${inputClass} mt-1 max-w-xs font-mono`} />
                  </label>
                </li>
                <li>
                  <label className={small}>
                    {mode === "all" ? "4" : "3"}. Your password
                    <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={`${inputClass} mt-1 max-w-xs`} />
                  </label>
                </li>
              </ol>
              <button type="button" onClick={doDelete} disabled={!canDelete || pending} className={btn("danger", "mt-4")} data-testid="cleanup-delete">
                {pending ? "Deleting…" : `Delete ${preview.p.sales + preview.p.deliveries} record(s) permanently`}
              </button>
            </>
          )}
        </div>
      )}

      {error && <p role="alert" className="mt-3 rounded-lg border border-brand-red/30 bg-brand-red/5 px-3 py-2 text-sm text-brand-red">{error}</p>}
      {done && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{done}</p>}
    </section>
  );
}
