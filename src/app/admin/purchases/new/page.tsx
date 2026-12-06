import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { PageHeader } from "@/components/ui";
import { formLists } from "@/features/purchases/form-data";
import { PurchaseForm } from "@/features/purchases/components/purchase-form";
import { pktInput } from "@/features/purchases/time";

export const metadata: Metadata = { title: "Record bulk purchase" };
export const dynamic = "force-dynamic";

export default async function NewPurchasePage() {
  await requirePermission("purchase.manage");
  const { items, suppliers } = await formLists();
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Record bulk purchase"
        back={{ href: "/admin/purchases", label: "Bulk purchase" }}
        description="Example: 30 Mann × Rs 8,000 = Rs 240,000, plus Rs 2,000 expenses = Rs 242,000. The quantity is added to raw stock (1 Mann = 40 kg). A purchase number (BP-…) is given automatically."
      />
      <PurchaseForm items={items} suppliers={suppliers} now={pktInput()} />
    </div>
  );
}
