import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireTill } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { PickupLocationForm } from "@/features/delivery/components/pickup-location-form";
import { TillHeader } from "@/components/layout/till-header";

export const metadata: Metadata = { title: "Shop pickup location" };

export default async function PickupLocationPage() {
  const user = await requireTill();
  if (!can(user, "branch.location", { branchId: user.branch.id })) redirect("/denied");
  const branch = await db.branch.findUniqueOrThrow({ where: { id: user.branch.id }, select: { name: true, address: true, pickupLocationUrl: true } });
  return (
    <div className="tabbar-pad min-h-dvh lg:pb-0">
      <TillHeader user={user} current="deliveries" />
      <main className="mx-auto max-w-lg px-4 py-6">
        <Link href="/deliveries" className="text-sm font-semibold text-navy-900 hover:underline">← Delivery orders</Link>
        <h1 className="mt-2 text-2xl font-bold text-navy-900">Shop pickup location</h1>
        <p className="mb-4 text-sm text-muted">
          {branch.name}
          {branch.address ? ` · ${branch.address}` : ""}. Sent to riders with “Copy details for rider”.
        </p>
        <div className="rounded-2xl border border-line bg-white p-5">
          <PickupLocationForm branchId={user.branch.id} initial={branch.pickupLocationUrl ?? ""} />
        </div>
      </main>
    </div>
  );
}
