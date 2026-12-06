import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { param, qs } from "@/lib/search-params";
import { d, formatQty, formatRs } from "@/lib/calculations/money";
import { methodLabel } from "@/lib/payment-methods";
import { ActiveBadge, Badge, Card, LinkButton, Notice, PageHeader, Table, td, th } from "@/components/ui";
import { accountDeleteBlockers, getAccountLedger } from "@/features/accounts/service";
import { AccountStatusActions } from "@/features/accounts/components/status-actions";
import { accountBalance, buildStatement, orderPayStates } from "@/features/accounts/ledger-calc";
import { accountNo, isDay, KIND_LABEL, niceDay, orderNo, ORDER_STATUS_LABEL, ORDER_STATUS_TONE, PAY_STATE_LABEL, PAY_STATE_TONE, paymentNo } from "@/features/accounts/format";
import { BalanceText, StatCard } from "@/features/accounts/components/bits";
import { VoidPaymentButton } from "@/features/accounts/components/record-actions";
import { unitText } from "@/features/inventory/units";

export const metadata: Metadata = { title: "Account" };
export const dynamic = "force-dynamic";

const TABS = [
  { key: "ledger", label: "Ledger" },
  { key: "orders", label: "Orders" },
  { key: "payments", label: "Payments" },
  { key: "products", label: "Products" },
] as const;

export default async function AccountPage({ params, searchParams }: PageProps<"/admin/accounts/[id]">) {
  const user = await requirePermission("accounts.view");
  const { id } = await params;
  const sp = await searchParams;
  const data = await getAccountLedger(id);
  if (!data) notFound();
  const { account: a, orders, payments, ledgerOrders, ledgerPayments } = data;
  const tab = TABS.find((t) => t.key === param(sp, "tab"))?.key ?? "ledger";
  const from = isDay(param(sp, "from")) ? param(sp, "from")! : null;
  const to = isDay(param(sp, "to")) ? param(sp, "to")! : null;

  const totals = accountBalance(a.openingBalance.toString(), ledgerOrders, ledgerPayments);
  const pay = orderPayStates(a.openingBalance.toString(), ledgerOrders, ledgerPayments);
  const pending = orders.filter((o) => o.status === "PENDING");
  const canOrder = a.isActive && (user.role === "SUPER_ADMIN" || user.branchIds.some((b) => can(user, "accounts.order", { branchId: b })));
  const canPay = can(user, "accounts.payment");
  const canManage = can(user, "accounts.manage");
  const blockers = canManage ? (await accountDeleteBlockers(a.id)).reasons : [];
  const saved = param(sp, "saved");
  const tabHref = (k: string) => `/admin/accounts/${a.id}${qs({ tab: k === "ledger" ? undefined : k, from: from ?? undefined, to: to ?? undefined })}`;

  return (
    <div className="max-w-6xl">
      <PageHeader
        title={a.name}
        back={{ href: "/admin/accounts", label: "Accounts" }}
        description={
          <>
            <span className="font-mono font-semibold text-navy-900" data-testid="account-no">
              {accountNo(a.number)}
            </span>{" "}
            · {KIND_LABEL[a.kind]} · since {niceDay(a.openedOn)} {a.archivedAt ? <Badge tone="gray">Archived</Badge> : <ActiveBadge active={a.isActive} />}
          </>
        }
        actions={
          <>
            {canOrder && <LinkButton href={`/admin/accounts/${a.id}/orders/new`}>+ New order</LinkButton>}
            {canPay && (
              <LinkButton href={`/admin/accounts/${a.id}/payments/new`} variant="secondary">
                Receive payment
              </LinkButton>
            )}
            <LinkButton href={`/admin/accounts/${a.id}/statement${qs({ from: from ?? undefined, to: to ?? undefined })}`} variant="outline">
              Statement / print
            </LinkButton>
            {canManage && (
              <LinkButton href={`/admin/accounts/${a.id}/edit`} variant="ghost">
                Edit
              </LinkButton>
            )}
          </>
        }
      />
      {saved && <Notice>{saved === "created" ? "Account created. You can now add its orders and payments." : "Account saved."}</Notice>}
      {a.archivedAt && <Notice tone="info">Archived — this customer no longer orders. All orders, payments and statements are kept; payments can still be received.</Notice>}
      {param(sp, "paid") && <Notice>Payment saved. The balance is updated.</Notice>}
      {param(sp, "order") && <Notice>Order saved{param(sp, "order") === "pending" ? " as pending. Mark it delivered when it leaves the branch." : ". Stock was taken from the branch and the balance is updated."}</Notice>}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="col-span-2 rounded-2xl border border-line bg-white p-4 shadow-[var(--shadow-card)] lg:col-span-1">
          <p className="text-xs font-semibold text-muted">Outstanding balance</p>
          <p className="mt-1" data-testid="account-balance">
            <BalanceText value={totals.balance.toFixed(2)} big />
          </p>
        </div>
        <StatCard label="Previous balance" value={formatRs(totals.opening.toFixed(2))} hint="When the account was opened" />
        <StatCard label="Total purchases" value={formatRs(totals.purchases.toFixed(2))} hint={`${ledgerOrders.filter((o) => o.status === "FULFILLED").length} delivered orders`} />
        <StatCard label="Total paid" value={formatRs(totals.paid.toFixed(2))} tone="green" hint={`${ledgerPayments.filter((p) => !p.voided).length} payments`} />
      </div>

      <div className="mb-5 grid gap-4 lg:grid-cols-3">
        <Card title="Contact" className="lg:col-span-2">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <Info label="Owner / manager" value={a.contactName} />
            <Info label="Phone" value={a.phone && <a href={`tel:${a.phone}`} className="font-semibold text-navy-900 hover:underline">{a.phone}</a>} />
            <Info
              label="WhatsApp"
              value={a.whatsapp && <a href={`https://wa.me/${a.whatsapp.replace(/\D/g, "").replace(/^0/, "92")}`} target="_blank" rel="noreferrer" className="font-semibold text-emerald-700 hover:underline">{a.whatsapp}</a>}
            />
            <Info label="Usual branch" value={a.branch?.name} />
            <Info label="Address" value={a.address} />
            <Info label="Location" value={a.location} />
            <Info label="Map" value={a.mapsUrl && <a href={a.mapsUrl} target="_blank" rel="noreferrer" className="font-semibold text-navy-900 hover:underline">Open in Google Maps ↗</a>} />
            <Info label="Notes" value={a.notes} />
          </dl>
          {canManage && (
            <div className="mt-4 border-t border-line pt-4">
              <p className="mb-2 text-xs font-bold tracking-wider text-muted uppercase">Account status</p>
              <AccountStatusActions id={a.id} name={a.name} active={a.isActive} archived={!!a.archivedAt} balance={totals.balance.toFixed(2)} blockers={blockers} />
            </div>
          )}
        </Card>
        <Card title="Pending deliveries">
          {pending.length === 0 ? (
            <p className="text-sm text-muted">No pending orders.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {pending.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-2">
                  <Link href={`/admin/accounts/${a.id}/orders/${o.id}`} className="font-semibold text-navy-900 hover:underline">
                    {orderNo(o.number)} · {niceDay(o.orderDate)}
                  </Link>
                  <span className="tabular-nums">{formatRs(o.total.toFixed(2))}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <nav aria-label="Account sections" className="mb-4 flex gap-1 overflow-x-auto rounded-xl border border-line bg-white p-1 print:hidden">
        {TABS.map((t) => (
          <Link key={t.key} href={tabHref(t.key)} aria-current={tab === t.key ? "page" : undefined} className="flex-1 rounded-lg px-4 py-2 text-center text-sm font-semibold whitespace-nowrap text-muted hover:text-navy-900 aria-[current]:bg-navy-900 aria-[current]:text-white">
            {t.label}
          </Link>
        ))}
      </nav>

      {(tab === "ledger" || tab === "products") && (
        <form className="mb-4 flex flex-wrap items-end gap-2 rounded-2xl border border-line bg-white p-3 print:hidden" aria-label="Date range">
          <input type="hidden" name="tab" value={tab === "ledger" ? "" : tab} />
          <label className="text-xs font-semibold text-muted">
            From
            <input type="date" name="from" defaultValue={from ?? ""} className="mt-1 block h-10 rounded-lg border border-line px-2 text-sm text-ink" />
          </label>
          <label className="text-xs font-semibold text-muted">
            To
            <input type="date" name="to" defaultValue={to ?? ""} className="mt-1 block h-10 rounded-lg border border-line px-2 text-sm text-ink" />
          </label>
          <button className="h-10 rounded-lg bg-navy-900 px-4 text-sm font-semibold text-white">Show</button>
          {(from || to) && (
            <Link href={tabHref(tab).replace(/[?&](from|to)=[^&]*/g, "")} className="h-10 px-2 text-sm leading-10 font-semibold text-muted hover:text-navy-900">
              All dates
            </Link>
          )}
        </form>
      )}

      {tab === "ledger" && <LedgerTab opening={a.openingBalance.toString()} orders={ledgerOrders} payments={ledgerPayments} from={from} to={to} accountId={a.id} />}

      {tab === "orders" && (
        <Table
          head={
            <tr>
              <th className={th}>Order</th>
              <th className={th}>Date</th>
              <th className={th}>Items</th>
              <th className={th}>Branch</th>
              <th className={`${th} text-end`}>Amount</th>
              <th className={th}>Status</th>
              <th className={th}>Payment</th>
            </tr>
          }
          empty={orders.length === 0 ? <p className="p-8 text-center text-sm text-muted">No orders yet.</p> : undefined}
        >
          {[...orders].reverse().map((o) => {
            const ps = pay.get(o.id);
            return (
              <tr key={o.id} className="hover:bg-offwhite" data-testid="order-row">
                <td className={td}>
                  <Link href={`/admin/accounts/${a.id}/orders/${o.id}`} className="font-mono font-semibold text-navy-900 hover:underline">
                    {orderNo(o.number)}
                  </Link>
                </td>
                <td className={td}>{niceDay(o.orderDate)}</td>
                <td className={`${td} max-w-xs`}>{ledgerOrders.find((x) => x.id === o.id)?.summary}</td>
                <td className={td}>{o.branch.code}</td>
                <td className={`${td} text-end font-semibold tabular-nums`}>{formatRs(o.total.toFixed(2))}</td>
                <td className={td}>
                  <Badge tone={ORDER_STATUS_TONE[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge>
                </td>
                <td className={td}>{ps && ps.state !== "NONE" ? <Badge tone={PAY_STATE_TONE[ps.state]}>{PAY_STATE_LABEL[ps.state]}</Badge> : "—"}</td>
              </tr>
            );
          })}
        </Table>
      )}

      {tab === "payments" && (
        <Table
          head={
            <tr>
              <th className={th}>Payment</th>
              <th className={th}>Date</th>
              <th className={`${th} text-end`}>Amount</th>
              <th className={th}>Method</th>
              <th className={th}>Reference</th>
              <th className={th}>Received by</th>
              <th className={th}>Notes</th>
              {canManage && <th className={th} aria-label="Actions"></th>}
            </tr>
          }
          empty={payments.length === 0 ? <p className="p-8 text-center text-sm text-muted">No payments yet.</p> : undefined}
        >
          {[...payments].reverse().map((p) => (
            <tr key={p.id} className={p.voidedAt ? "bg-offwhite text-muted" : "hover:bg-offwhite"} data-testid="payment-row">
              <td className={`${td} font-mono`}>
                {paymentNo(p.number)}
                {p.order && <span className="block text-xs">for {orderNo(p.order.number)}</span>}
              </td>
              <td className={td}>{niceDay(p.paidOn)}</td>
              <td className={`${td} text-end font-semibold tabular-nums ${p.voidedAt ? "line-through" : "text-emerald-700"}`}>{formatRs(p.amount.toFixed(2))}</td>
              <td className={td}>{methodLabel(p.method)}</td>
              <td className={td}>{p.reference ?? "—"}</td>
              <td className={td}>{p.receivedBy.name}</td>
              <td className={td}>{p.voidedAt ? <Badge tone="gray">Voided: {p.voidReason}</Badge> : (p.notes ?? "—")}</td>
              {canManage && <td className={td}>{!p.voidedAt && <VoidPaymentButton paymentId={p.id} />}</td>}
            </tr>
          ))}
        </Table>
      )}

      {tab === "products" && <ProductsTab orders={orders} from={from} to={to} />}
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex gap-2 sm:block">
      <dt className="w-32 shrink-0 text-xs font-semibold text-muted sm:w-auto">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{value || "—"}</dd>
    </div>
  );
}

function LedgerTab({ opening, orders, payments, from, to, accountId }: { opening: string; orders: Parameters<typeof buildStatement>[1]; payments: Parameters<typeof buildStatement>[2]; from: string | null; to: string | null; accountId: string }) {
  const s = buildStatement(opening, orders, payments, from, to);
  return (
    <>
      <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label={from ? `Balance before ${niceDay(from)}` : "Previous balance"} value={formatRs(s.previous.toFixed(2))} />
        <StatCard label="Orders in period" value={formatRs(s.purchases.toFixed(2))} />
        <StatCard label="Payments in period" value={formatRs(s.paid.toFixed(2))} tone="green" />
        <StatCard label={to ? `Balance on ${niceDay(to)}` : "Current balance"} value={formatRs(s.closing.toFixed(2))} tone={s.closing.greaterThan(0) ? "red" : "green"} />
      </div>
      <Table
        head={
          <tr>
            <th className={th}>Date</th>
            <th className={th}>Entry</th>
            <th className={th}>Details</th>
            <th className={`${th} text-end`}>Order (Dr)</th>
            <th className={`${th} text-end`}>Payment (Cr)</th>
            <th className={`${th} text-end`}>Balance</th>
          </tr>
        }
      >
        <tr className="bg-offwhite">
          <td className={td}>{from ? niceDay(from) : "—"}</td>
          <td className={`${td} font-semibold`} colSpan={4}>
            {from ? "Balance brought forward" : "Previous balance (opening)"}
          </td>
          <td className={`${td} text-end font-bold tabular-nums`}>{formatRs(s.previous.toFixed(2))}</td>
        </tr>
        {s.entries.map((e) => (
          <tr key={`${e.kind}-${e.id}`} className="hover:bg-offwhite" data-testid="ledger-row">
            <td className={td}>{niceDay(e.day)}</td>
            <td className={`${td} font-mono`}>
              {e.kind === "order" ? (
                <Link href={`/admin/accounts/${accountId}/orders/${e.id}`} className="font-semibold text-navy-900 hover:underline">
                  {orderNo(e.number)}
                </Link>
              ) : (
                paymentNo(e.number)
              )}
            </td>
            <td className={`${td} max-w-xs`}>{e.kind === "order" ? e.summary : `${methodLabel(e.method)}${e.reference ? ` · ${e.reference}` : ""}${e.receivedBy ? ` · by ${e.receivedBy}` : ""}`}</td>
            <td className={`${td} text-end tabular-nums`}>{e.debit.isZero() ? "" : formatRs(e.debit.toFixed(2))}</td>
            <td className={`${td} text-end tabular-nums text-emerald-700`}>{e.credit.isZero() ? "" : formatRs(e.credit.toFixed(2))}</td>
            <td className={`${td} text-end font-semibold tabular-nums`}>{formatRs(e.balance.toFixed(2))}</td>
          </tr>
        ))}
        {s.entries.length === 0 && (
          <tr>
            <td className={`${td} text-center text-muted`} colSpan={6}>
              No orders or payments in this period.
            </td>
          </tr>
        )}
      </Table>
    </>
  );
}

function ProductsTab({ orders, from, to }: { orders: NonNullable<Awaited<ReturnType<typeof getAccountLedger>>>["orders"]; from: string | null; to: string | null }) {
  const rows = new Map<string, { name: string; unit: string; qty: ReturnType<typeof d>; amount: ReturnType<typeof d>; orders: number; last: Date }>();
  for (const o of orders) {
    if (o.status !== "FULFILLED") continue;
    const day = o.orderDate.toISOString().slice(0, 10);
    if ((from && day < from) || (to && day > to)) continue;
    for (const i of o.items) {
      const k = `${i.productId}|${i.variantId ?? ""}`;
      const r = rows.get(k) ?? { name: i.productName, unit: unitText(i.unit, i.unitLabel), qty: d(0), amount: d(0), orders: 0, last: o.orderDate };
      r.qty = r.qty.plus(i.quantity.toString());
      r.amount = r.amount.plus(i.lineTotal.toString());
      r.orders += 1;
      if (o.orderDate > r.last) r.last = o.orderDate;
      rows.set(k, r);
    }
  }
  const list = [...rows.values()].sort((x, y) => y.amount.comparedTo(x.amount));
  return (
    <Table
      head={
        <tr>
          <th className={th}>Product</th>
          <th className={`${th} text-end`}>Quantity</th>
          <th className={`${th} text-end`}>Avg. price</th>
          <th className={`${th} text-end`}>Amount</th>
          <th className={th}>Orders</th>
          <th className={th}>Last ordered</th>
        </tr>
      }
      empty={list.length === 0 ? <p className="p-8 text-center text-sm text-muted">No delivered orders in this period.</p> : undefined}
    >
      {list.map((r) => (
        <tr key={r.name} className="hover:bg-offwhite">
          <td className={`${td} font-semibold`}>{r.name}</td>
          <td className={`${td} text-end tabular-nums`}>
            {formatQty(r.qty.toFixed(3))} {r.unit}
          </td>
          <td className={`${td} text-end tabular-nums`}>{r.qty.isZero() ? "—" : formatRs(r.amount.dividedBy(r.qty).toFixed(2))}</td>
          <td className={`${td} text-end font-semibold tabular-nums`}>{formatRs(r.amount.toFixed(2))}</td>
          <td className={td}>{r.orders}</td>
          <td className={td}>{niceDay(r.last)}</td>
        </tr>
      ))}
    </Table>
  );
}
