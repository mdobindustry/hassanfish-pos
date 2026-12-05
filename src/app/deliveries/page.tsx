import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { requireTill } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { DeliveryTable } from "@/features/delivery/components/delivery-table";
import { TillHeader } from "@/components/layout/till-header";
import { param } from "@/lib/search-params";

export const metadata: Metadata = { title: "Delivery orders" };

const TABS = [
  { key: "active", label: "Open", where: { status: { in: ["PENDING", "DISPATCHED"] } } },
  { key: "delivered", label: "Delivered", where: { status: "DELIVERED" } },
  { key: "cancelled", label: "Cancelled", where: { status: "CANCELLED" } },
  { key: "all", label: "All", where: {} },
] as const;

/** Delivery orders of the current branch (any till of the branch can print the slip when the rider arrives). */
export default async function DeliveriesPage({ searchParams }: PageProps<"/deliveries">) {
  const user = await requireTill();
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === param(sp, "tab", 12)) ?? TABS[0];
  const q = param(sp, "q", 40);
  const where: Prisma.DeliveryOrderWhereInput = {
    branchId: user.branch.id,
    ...(tab.where as Prisma.DeliveryOrderWhereInput),
    ...(q && { OR: [{ orderNo: { contains: q.toUpperCase() } }, { customerName: { contains: q, mode: "insensitive" } }, { customerPhone: { contains: q } }, { receiverPhone: { contains: q } }, { riderVehicle: { contains: q.toUpperCase() } }, { riderPhone: { contains: q } }] }),
  };
  const [rows, branch] = await Promise.all([
    db.deliveryOrder.findMany({ where, orderBy: { createdAt: "desc" }, take: 100, include: { branch: { select: { code: true } } } }),
    db.branch.findUniqueOrThrow({ where: { id: user.branch.id }, select: { pickupLocationUrl: true } }),
  ]);
  return (
    <div className="tabbar-pad flex min-h-dvh flex-col lg:pb-0">
      <TillHeader user={user} current="deliveries" />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-navy-900">Delivery orders</h1>
            <p className="text-sm text-muted">Phone/WhatsApp orders sent with inDrive, Bykea, Yango or another rider.</p>
          </div>
          {can(user, "delivery.create", { branchId: user.branch.id }) && (
            <Link href="/pos" title="Add the items on the billing screen, then press Deliver order" className="inline-flex h-12 items-center rounded-xl bg-brand-red px-5 font-bold text-white hover:bg-brand-red-dark">
              + New order (billing)
            </Link>
          )}
        </div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white px-4 py-3 text-sm">
          <span>
            <span className="font-semibold">Shop pickup location:</span>{" "}
            {branch.pickupLocationUrl ? (
              <a href={branch.pickupLocationUrl} target="_blank" rel="noopener noreferrer" className="break-all text-navy-900 underline">
                {branch.pickupLocationUrl}
              </a>
            ) : (
              <span className="text-amber-800">not set yet</span>
            )}
          </span>
          {can(user, "branch.location", { branchId: user.branch.id }) && (
            <Link href="/deliveries/location" className="font-semibold text-navy-900 underline">
              {branch.pickupLocationUrl ? "Change" : "Set location"}
            </Link>
          )}
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <nav className="flex gap-1.5 overflow-x-auto" aria-label="Filter">
            {TABS.map((t) => (
              <Link key={t.key} href={`/deliveries?tab=${t.key}`} aria-current={t.key === tab.key ? "page" : undefined} className="h-9 shrink-0 rounded-full border border-line bg-white px-4 py-1.5 text-sm font-semibold aria-[current=page]:border-navy-900 aria-[current=page]:bg-navy-900 aria-[current=page]:text-white">
                {t.label}
              </Link>
            ))}
          </nav>
          <form className="ms-auto flex gap-2" role="search">
            <input type="hidden" name="tab" value={tab.key} />
            <input name="q" defaultValue={q} placeholder="Order no, name, phone, bike no" aria-label="Search delivery orders" className="h-9 w-56 rounded-lg border border-line bg-white px-3 text-sm" />
            <button className="h-9 rounded-lg bg-navy-900 px-3 text-sm font-semibold text-white">Find</button>
          </form>
        </div>
        <DeliveryTable rows={rows} showBranch={false} />
      </main>
    </div>
  );
}
