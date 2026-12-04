import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireTill } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { getTillCatalog } from "@/features/billing/catalog";
import { getSettings } from "@/features/settings/queries";
import { getPrintInfo } from "@/features/billing/print-info";
import { Till } from "@/features/billing/components/till";
import { TillHeader } from "@/components/layout/till-header";

export const metadata: Metadata = { title: "New delivery order" };

/** Same item picker as billing; finishing asks for customer, location, rider service and payment. */
export default async function NewDeliveryPage() {
  const user = await requireTill();
  if (!can(user, "delivery.create", { branchId: user.branch.id })) redirect("/denied");
  const [{ items, categories }, settings, printInfo] = await Promise.all([getTillCatalog(user.branch.id), getSettings(), getPrintInfo(user.branch.id, user.name)]);
  return (
    <div className="flex h-dvh flex-col">
      <TillHeader user={user} current="deliveries" />
      <div className="shrink-0 bg-amber-400 px-3 py-1.5 text-center text-sm font-bold text-navy-950">New delivery order — add the items, then “Customer &amp; delivery”</div>
      <Till
        mode="delivery"
        items={items}
        categories={categories}
        userId={user.id}
        branchId={user.branch.id}
        storageKey={`hfs-pos:delivery:${user.id}:${user.branch.id}`}
        settings={{ taxPercent: settings.taxPercent, taxLabel: settings.taxLabel, rounding: settings.rounding, cashierMaxDiscountPercent: settings.cashierMaxDiscountPercent }}
        perms={{ canApplyDiscount: can(user, "discount.apply"), canOverrideDiscount: can(user, "discount.override") }}
        printInfo={printInfo}
      />
    </div>
  );
}
