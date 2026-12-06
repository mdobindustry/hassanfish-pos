import type { Metadata } from "next";
import Link from "next/link";
import { requireTill } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { myTickets, openTickets, type TicketView } from "@/features/orders/service";
import { TillHeader } from "@/components/layout/till-header";
import { formatQty, formatRs } from "@/lib/calculations/money";
import { CancelTicketButton } from "@/features/orders/components/cancel-ticket-button";

export const metadata: Metadata = { title: "Orders" };
export const dynamic = "force-dynamic";

const time = (iso: string) => new Date(iso).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });
const no = (n: number) => `#${String(n).padStart(4, "0")}`;
const STATUS = { OPEN: ["Waiting for cashier", "bg-amber-100 text-amber-900"], BILLED: ["Billed", "bg-emerald-100 text-emerald-900"], CANCELLED: ["Cancelled", "bg-gray-100 text-gray-600"] } as const;

/** Cashier: orders waiting to be billed. Order taker: their own orders of today and what happened to them. */
export default async function OrdersPage() {
  const user = await requireTill();
  const b = { branchId: user.branch.id };
  const cashier = can(user, "pos.sell", b);
  const [waiting, mine] = await Promise.all([cashier ? openTickets(user, user.branch.id) : Promise.resolve([] as TicketView[]), can(user, "order.take", b) ? myTickets(user, user.branch.id) : Promise.resolve([] as TicketView[])]);
  return (
    <div className="tabbar-pad min-h-dvh bg-offwhite lg:pb-0">
      <TillHeader user={user} current="orders" />
      <main className="mx-auto max-w-4xl px-4 py-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-navy-900 sm:text-2xl">{cashier ? "Waiting orders" : "My orders"}</h1>
            <p className="text-sm text-muted">{cashier ? "Orders sent by order takers. Open one to bill it; it is then marked billed." : "Orders you sent today. The cashier bills them."}</p>
          </div>
          <Link href="/pos" className="inline-flex h-12 items-center gap-2 rounded-xl bg-brand-red px-5 text-base font-bold text-white shadow-md shadow-brand-red/25">
            <span aria-hidden className="text-xl leading-none">+</span> New order
          </Link>
        </div>
        {cashier && <TicketList tickets={waiting} cashier empty="No orders waiting right now." />}
        {mine.length > 0 && (
          <>
            {cashier && <h2 className="mt-8 mb-3 text-lg font-bold text-navy-900">Orders I sent</h2>}
            <TicketList tickets={mine} cashier={false} empty="" />
          </>
        )}
        {!cashier && mine.length === 0 && <p className="rounded-2xl border border-dashed border-line bg-white p-8 text-center text-muted">No orders yet today. Tap “New order” to start.</p>}
      </main>
    </div>
  );
}

function TicketList({ tickets, cashier, empty }: { tickets: TicketView[]; cashier: boolean; empty: string }) {
  if (tickets.length === 0) return empty ? <p className="rounded-2xl border border-dashed border-line bg-white p-8 text-center text-muted">{empty}</p> : null;
  return (
    <ul className="grid gap-3 md:grid-cols-2" data-testid={cashier ? "waiting-list" : "my-orders"}>
      {tickets.map((t) => {
        const [label, cls] = STATUS[t.status];
        return (
          <li key={t.id} className="flex flex-col rounded-2xl border border-line bg-white p-4 shadow-[var(--shadow-card)]">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <span className="rounded-lg bg-navy-900 px-2 py-1 font-mono text-sm font-bold text-white">{no(t.number)}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${t.kind === "DELIVERY" ? "bg-sky-100 text-sky-900" : "bg-emerald-50 text-emerald-900"}`}>{t.kind === "DELIVERY" ? "Delivery" : "In-store"}</span>
              </span>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${cls}`}>{label}</span>
            </div>
            <p className="mt-2 text-xs text-muted">
              {time(t.createdAt)} · by {t.createdBy}
            </p>
            {(t.customerName || t.customerPhone) && (
              <p className="mt-1 text-sm font-semibold">
                {t.customerName} {t.customerPhone && <span className="font-normal text-muted">· {t.customerPhone}</span>}
              </p>
            )}
            {t.address && <p className="text-sm text-muted">{t.address}</p>}
            <ul className="mt-2 space-y-0.5 text-sm">
              {t.lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span className="min-w-0 truncate">{l.name}</span>
                  <span className="shrink-0 tabular-nums text-muted">
                    {formatQty(l.quantity)} {l.unitLabel}
                  </span>
                </li>
              ))}
            </ul>
            {t.note && <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">Note: {t.note}</p>}
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
              <span className="text-lg font-extrabold tabular-nums">{formatRs(t.estimatedTotal)}</span>
              {t.billedRef && <span className="font-mono text-sm font-semibold text-emerald-800">{t.billedRef}</span>}
            </div>
            {t.status === "OPEN" && (
              <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
                {cashier ? (
                  <Link href={`/pos?ticket=${t.id}`} className="grid h-12 place-items-center rounded-xl bg-brand-red text-base font-bold text-white">
                    Open &amp; bill
                  </Link>
                ) : (
                  <span className="grid h-12 place-items-center rounded-xl bg-amber-50 text-sm font-semibold text-amber-900">Waiting for the cashier</span>
                )}
                <CancelTicketButton id={t.id} label={no(t.number)} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
