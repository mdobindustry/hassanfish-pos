import { dateTime } from "@/lib/dates";

type Entry = { id: string; action: string; createdAt: Date; metadata: unknown; actor: { name: string } | null };

const ACTION: Record<string, string> = {
  "purchase.create": "Recorded",
  "purchase.edit": "Corrected",
  "purchase.return": "Returned to supplier",
  "purchase.void": "Cancelled",
  "raw.issue": "Issued",
  "raw.issue.cancel": "Issue cancelled",
};
const FIELD: Record<string, string> = { purchasedAt: "Date", supplier: "Supplier", quantity: "Quantity", unit: "Unit", rate: "Rate", expenses: "Expenses", total: "Total", notes: "Notes" };
const show = (k: string, v: unknown) => (v == null || v === "" ? "—" : k === "purchasedAt" ? dateTime.format(new Date(String(v))) : String(v));

/** Who did what and when; corrections show each changed value (old → new). */
export function AuditTrail({ entries }: { entries: Entry[] }) {
  if (entries.length === 0) return <p className="text-sm text-muted">No history yet.</p>;
  return (
    <ol className="space-y-3" data-testid="audit-trail">
      {entries.map((e) => {
        const m = (e.metadata ?? {}) as { from?: Record<string, unknown>; to?: Record<string, unknown>; reason?: string; quantity?: string; refund?: string };
        const changes = m.from && m.to ? Object.keys(FIELD).filter((k) => show(k, m.from![k]) !== show(k, m.to![k])) : [];
        return (
          <li key={e.id} className="rounded-xl border border-line bg-white p-3 text-sm">
            <p>
              <b>{ACTION[e.action] ?? e.action}</b> by {e.actor?.name ?? "—"} · <span className="text-muted">{dateTime.format(e.createdAt)}</span>
            </p>
            {changes.length > 0 && (
              <ul className="mt-1 text-xs">
                {changes.map((k) => (
                  <li key={k}>
                    {FIELD[k]}: <s className="text-muted">{show(k, m.from![k])}</s> → <b>{show(k, m.to![k])}</b>
                  </li>
                ))}
              </ul>
            )}
            {e.action === "purchase.return" && <p className="text-xs">Quantity {m.quantity}, money back Rs {m.refund}</p>}
            {m.reason && <p className="text-xs text-muted">Reason: {m.reason}</p>}
          </li>
        );
      })}
    </ol>
  );
}
