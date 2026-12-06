import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { param } from "@/lib/search-params";
import { formatQty, formatRs } from "@/lib/calculations/money";
import { methodLabel } from "@/lib/payment-methods";
import { dateTime } from "@/lib/dates";
import { Badge, Card, LinkButton, Notice, PageHeader } from "@/components/ui";
import { getSettings } from "@/features/settings/queries";
import { accountNo, niceDay, orderNo, ORDER_STATUS_LABEL, ORDER_STATUS_TONE, PAY_STATE_LABEL, PAY_STATE_TONE, paymentNo } from "@/features/accounts/format";
import { getAccountLedger } from "@/features/accounts/service";
import { orderPayStates } from "@/features/accounts/ledger-calc";
import { CancelOrderButton, FulfilOrderButton } from "@/features/accounts/components/record-actions";
import { PrintThis } from "@/features/accounts/components/print-this";
import { unitText } from "@/features/inventory/units";
import { MOVEMENT_LABEL } from "@/features/inventory/queries";

export const metadata: Metadata = { title: "Account order" };
export const dynamic = "force-dynamic";

export default async function AccountOrderPage({ params, searchParams }: PageProps<"/admin/accounts/[id]/orders/[orderId]">) {
  const user = await requirePermission("accounts.view");
  const { id, orderId } = await params;
  const sp = await searchParams;
  const data = await getAccountLedger(id);
  const order = data?.orders.find((o) => o.id === orderId);
  if (!data || !order) notFound();
  const a = data.account;
  const [movements, people, settings] = await Promise.all([
    db.stockMovement.findMany({ where: { accountOrderId: order.id }, orderBy: { createdAt: "asc" } }),
    db.user.findMany({ where: { id: { in: [order.fulfilledById, order.cancelledById].filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
    getSettings(),
  ]);
  const who = (uid: string | null) => people.find((p) => p.id === uid)?.name ?? "—";
  const ps = orderPayStates(a.openingBalance.toString(), data.ledgerOrders, data.ledgerPayments).get(order.id);
  const linked = data.payments.filter((p) => p.orderId === order.id);
  const canChange = order.status !== "CANCELLED" && (can(user, "accounts.manage") || can(user, "accounts.order", { branchId: order.branchId }));
  const saved = param(sp, "saved");
  return (
    <div className="max-w-4xl">
      <PageHeader
        title={`Order ${orderNo(order.number)}`}
        back={{ href: `/admin/accounts/${a.id}?tab=orders`, label: a.name }}
        description={
          <>
            {niceDay(order.orderDate)} · {order.branch.name} <Badge tone={ORDER_STATUS_TONE[order.status]}>{ORDER_STATUS_LABEL[order.status]}</Badge>{" "}
            {ps && ps.state !== "NONE" && <Badge tone={PAY_STATE_TONE[ps.state]}>{PAY_STATE_LABEL[ps.state]}</Badge>}
          </>
        }
        actions={
          <>
            <PrintThis label="Print delivery slip" primary />
            {canChange && order.status === "PENDING" && can(user, "accounts.order", { branchId: order.branchId }) && <FulfilOrderButton orderId={order.id} />}
            {canChange && (
              <LinkButton href={`/admin/accounts/${a.id}/orders/${order.id}/edit`} variant="outline">
                Correct order
              </LinkButton>
            )}
            {canChange && <CancelOrderButton orderId={order.id} delivered={order.status === "FULFILLED"} />}
          </>
        }
      />
      {saved === "delivered" && <Notice>Order saved. Stock was taken from {order.branch.name} and the amount is added to the account.</Notice>}
      {saved === "pending" && <Notice tone="info">Order saved as pending. Mark it delivered when it leaves the branch; stock is taken then.</Notice>}
      {saved === "edited" && <Notice>Order corrected. The balance and stock are updated.</Notice>}
      {order.status === "CANCELLED" && (
        <Notice tone="error">
          Cancelled by {who(order.cancelledById)} on {order.cancelledAt ? dateTime.format(order.cancelledAt) : "—"}: {order.cancelReason}
        </Notice>
      )}

      {/* The slip: printed as is (navigation and buttons are hidden on paper). */}
      <article className="rounded-2xl border border-line bg-white p-5 shadow-[var(--shadow-card)] print:border-0 print:p-0 print:shadow-none" data-testid="order-slip">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            <p className="text-lg font-extrabold text-navy-900">{settings.storeName}</p>
            <p className="text-sm text-muted">{order.branch.name}</p>
          </div>
          <div className="text-end text-sm">
            <p className="font-bold text-navy-900">Delivery slip / bill</p>
            <p className="font-mono">{orderNo(order.number)}</p>
            <p>{niceDay(order.orderDate)}</p>
          </div>
        </header>
        <div className="grid gap-1 border-b border-line py-3 text-sm sm:grid-cols-2">
          <p>
            <span className="text-muted">Customer: </span>
            <span className="font-semibold">{a.name}</span> <span className="font-mono text-muted">({accountNo(a.number)})</span>
          </p>
          {a.phone && (
            <p>
              <span className="text-muted">Phone: </span>
              {a.phone}
            </p>
          )}
          {a.address && (
            <p className="sm:col-span-2">
              <span className="text-muted">Address: </span>
              {a.address}
            </p>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="mt-3 w-full min-w-[480px] text-sm">
            <thead className="border-b border-line text-left text-xs text-muted uppercase">
              <tr>
                <th className="py-2 pe-2">#</th>
                <th className="py-2 pe-2">Item</th>
                <th className="py-2 pe-2">Category</th>
                <th className="py-2 pe-2 text-end">Qty</th>
                <th className="py-2 pe-2 text-end">Rate</th>
                <th className="py-2 text-end">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {order.items.map((i, n) => (
                <tr key={i.id}>
                  <td className="py-2 pe-2 text-muted">{n + 1}</td>
                  <td className="py-2 pe-2 font-semibold">{i.productName}</td>
                  <td className="py-2 pe-2 text-muted">{i.categoryName ?? "—"}</td>
                  <td className="py-2 pe-2 text-end tabular-nums">
                    {formatQty(i.quantity.toFixed(3))} {unitText(i.unit, i.unitLabel)}
                  </td>
                  <td className="py-2 pe-2 text-end tabular-nums">{formatRs(i.unitPrice.toFixed(2))}</td>
                  <td className="py-2 text-end font-semibold tabular-nums">{formatRs(i.lineTotal.toFixed(2))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ms-auto mt-3 max-w-xs space-y-1 border-t border-line pt-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-muted">Items total</dt>
            <dd className="tabular-nums">{formatRs(order.subtotal.toFixed(2))}</dd>
          </div>
          {!order.extraCharges.isZero() && (
            <div className="flex justify-between">
              <dt className="text-muted">Extra charges{order.extraNote ? ` (${order.extraNote})` : ""}</dt>
              <dd className="tabular-nums">{formatRs(order.extraCharges.toFixed(2))}</dd>
            </div>
          )}
          <div className="flex justify-between text-lg font-extrabold text-navy-900">
            <dt>Final amount</dt>
            <dd className="tabular-nums">{formatRs(order.total.toFixed(2))}</dd>
          </div>
          {linked.filter((p) => !p.voidedAt).map((p) => (
            <div key={p.id} className="flex justify-between text-emerald-700">
              <dt>Paid ({methodLabel(p.method)})</dt>
              <dd className="tabular-nums">− {formatRs(p.amount.toFixed(2))}</dd>
            </div>
          ))}
        </dl>
        {order.notes && <p className="mt-3 text-sm">Note: {order.notes}</p>}
        <div className="mt-10 hidden grid-cols-2 gap-10 text-center text-xs text-muted print:grid">
          <p className="border-t border-ink pt-1">Delivered by</p>
          <p className="border-t border-ink pt-1">Received by (customer)</p>
        </div>
      </article>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 print:hidden">
        <Card title="History">
          <ul className="space-y-1 text-sm">
            <li>
              Recorded by {order.createdBy.name} · {dateTime.format(order.createdAt)}
            </li>
            {order.fulfilledAt && (
              <li>
                Delivered by {who(order.fulfilledById)} · {dateTime.format(order.fulfilledAt)}
              </li>
            )}
            {order.editCount > 0 && (
              <li>
                Corrected {order.editCount}× (see{" "}
                <Link className="font-semibold text-navy-900 hover:underline" href="/admin/audit?action=account.order.edit">
                  audit log
                </Link>
                )
              </li>
            )}
            {linked.map((p) => (
              <li key={p.id}>
                {paymentNo(p.number)}: {formatRs(p.amount.toFixed(2))} {methodLabel(p.method)} {p.voidedAt && <Badge tone="gray">voided</Badge>}
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Stock movements" description={`Branch: ${order.branch.name}`}>
          {movements.length === 0 ? (
            <p className="text-sm text-muted">{order.status === "PENDING" ? "No stock taken yet (pending)." : "None."}</p>
          ) : (
            <ul className="space-y-1 text-sm" data-testid="order-movements">
              {movements.map((m) => (
                <li key={m.id} className="flex justify-between gap-2">
                  <span>
                    {MOVEMENT_LABEL[m.type] ?? m.type}: {m.name}
                  </span>
                  <span className={`tabular-nums ${m.quantity.isNegative() ? "text-brand-red" : "text-emerald-700"}`}>
                    {m.quantity.isNegative() ? "" : "+"}
                    {formatQty(m.quantity.toFixed(3))} {unitText(m.unit, m.unitLabel)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
