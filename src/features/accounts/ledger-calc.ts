/**
 * Pure ledger maths for hotel / restaurant accounts (no database; unit-tested).
 *
 * Balance = opening balance + delivered (FULFILLED) orders − payments that were not voided.
 * Pending orders are listed but not charged until delivered; cancelled orders never count.
 * A negative balance means the customer has paid in advance.
 */
import { d, type Num, Decimal } from "@/lib/calculations/money";
import type { PayState } from "./format";

export type LedgerOrder = { id: string; number: number; day: string; createdAt: Date; total: Num; status: "PENDING" | "FULFILLED" | "CANCELLED"; itemCount?: number; summary?: string };
export type LedgerPayment = { id: string; number: number; day: string; createdAt: Date; amount: Num; method: string; reference?: string | null; voided: boolean; receivedBy?: string | null; notes?: string | null };

export type LedgerEntry =
  | { kind: "order"; id: string; number: number; day: string; createdAt: Date; debit: Decimal; credit: Decimal; balance: Decimal; summary?: string }
  | { kind: "payment"; id: string; number: number; day: string; createdAt: Date; debit: Decimal; credit: Decimal; balance: Decimal; method: string; reference?: string | null; receivedBy?: string | null; notes?: string | null };

const charged = (o: LedgerOrder) => o.status === "FULFILLED";

export function accountBalance(opening: Num, orders: LedgerOrder[], payments: LedgerPayment[]) {
  const purchases = orders.filter(charged).reduce((s, o) => s.plus(d(o.total)), d(0));
  const paid = payments.filter((p) => !p.voided).reduce((s, p) => s.plus(d(p.amount)), d(0));
  return { opening: d(opening), purchases, paid, balance: d(opening).plus(purchases).minus(paid) };
}

const byTime = (a: { day: string; createdAt: Date }, b: { day: string; createdAt: Date }) => (a.day === b.day ? a.createdAt.getTime() - b.createdAt.getTime() : a.day < b.day ? -1 : 1);

/**
 * Statement for an inclusive day range (null = open-ended). The previous balance is everything before
 * `from` (including the opening balance); each entry carries the running balance after it.
 */
export function buildStatement(opening: Num, orders: LedgerOrder[], payments: LedgerPayment[], from: string | null, to: string | null) {
  const inRange = (day: string) => (!from || day >= from) && (!to || day <= to);
  const before = (day: string) => !!from && day < from;
  const all = [
    ...orders.filter(charged).map((o) => ({ kind: "order" as const, o })),
    ...payments.filter((p) => !p.voided).map((p) => ({ kind: "payment" as const, p })),
  ];
  let previous = d(opening);
  for (const x of all) {
    const day = x.kind === "order" ? x.o.day : x.p.day;
    if (before(day)) previous = x.kind === "order" ? previous.plus(d(x.o.total)) : previous.minus(d(x.p.amount));
  }
  const rows = all
    .filter((x) => inRange(x.kind === "order" ? x.o.day : x.p.day))
    .map((x) => (x.kind === "order" ? { ...x, day: x.o.day, createdAt: x.o.createdAt } : { ...x, day: x.p.day, createdAt: x.p.createdAt }))
    .sort(byTime);
  let running = previous;
  let purchases = d(0);
  let paid = d(0);
  const entries: LedgerEntry[] = rows.map((x) => {
    if (x.kind === "order") {
      const amt = d(x.o.total);
      running = running.plus(amt);
      purchases = purchases.plus(amt);
      return { kind: "order", id: x.o.id, number: x.o.number, day: x.o.day, createdAt: x.o.createdAt, debit: amt, credit: d(0), balance: running, summary: x.o.summary };
    }
    const amt = d(x.p.amount);
    running = running.minus(amt);
    paid = paid.plus(amt);
    return { kind: "payment", id: x.p.id, number: x.p.number, day: x.p.day, createdAt: x.p.createdAt, debit: d(0), credit: amt, balance: running, method: x.p.method, reference: x.p.reference, receivedBy: x.p.receivedBy, notes: x.p.notes };
  });
  return { previous, purchases, paid, closing: running, entries };
}

/**
 * Payment status per order: all payments are applied to the oldest debt first (opening balance, then
 * delivered orders by date), so "Paid" means the account has paid at least up to and including that order.
 */
export function orderPayStates(opening: Num, orders: LedgerOrder[], payments: LedgerPayment[]): Map<string, { state: PayState; paid: Decimal; due: Decimal }> {
  let pool = payments.filter((p) => !p.voided).reduce((s, p) => s.plus(d(p.amount)), d(0));
  const open = d(opening);
  if (open.greaterThan(0)) pool = Decimal.max(pool.minus(open), d(0));
  else pool = pool.plus(open.abs()); // an opening advance pays for later orders
  const out = new Map<string, { state: PayState; paid: Decimal; due: Decimal }>();
  for (const o of [...orders].sort(byTime)) {
    if (!charged(o)) {
      out.set(o.id, { state: "NONE", paid: d(0), due: d(0) });
      continue;
    }
    const total = d(o.total);
    const paid = Decimal.min(pool, total);
    pool = pool.minus(paid);
    const due = total.minus(paid);
    out.set(o.id, { state: due.isZero() ? "PAID" : paid.isZero() ? "UNPAID" : "PARTLY", paid, due });
  }
  return out;
}
