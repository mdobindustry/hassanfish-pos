import type { Metadata } from "next";
import { requireTill } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { getTillCatalog } from "@/features/billing/catalog";
import { getSettings } from "@/features/settings/queries";
import { getPrintInfo } from "@/features/billing/print-info";
import { Till } from "@/features/billing/components/till";
import { TillHeader } from "@/components/layout/till-header";

export const metadata: Metadata = { title: "Till" };

export default async function PosPage() {
  const user = await requireTill();
  const [{ items, categories }, settings, printInfo] = await Promise.all([getTillCatalog(user.branch.id), getSettings(), getPrintInfo(user.branch.id, user.name)]);
  return (
    <div className="tabbar-space flex h-dvh flex-col lg:pb-0">
      <TillHeader user={user} current="pos" />
      <Till
        items={items}
        categories={categories}
        userId={user.id}
        branchId={user.branch.id}
        storageKey={`hfs-pos:bill:${user.id}:${user.branch.id}`}
        settings={{ taxPercent: settings.taxPercent, taxLabel: settings.taxLabel, rounding: settings.rounding, cashierMaxDiscountPercent: settings.cashierMaxDiscountPercent }}
        perms={{
          canApplyDiscount: can(user, "discount.apply"),
          canOverrideDiscount: can(user, "discount.override"),
          canDeliver: can(user, "delivery.create", { branchId: user.branch.id }),
          canSell: can(user, "pos.sell", { branchId: user.branch.id }),
          canTakeOrders: can(user, "order.take", { branchId: user.branch.id }),
        }}
        printInfo={printInfo}
      />
    </div>
  );
}
