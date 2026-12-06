import "server-only";
import { db } from "@/lib/db/client";
import { getSettings } from "@/features/settings/queries";
import type { PrintInfo } from "@/features/billing/components/till";

/** Shop/branch/cashier details for bills and rider slips printed on the device. */
export async function getPrintInfo(branchId: string, cashierName: string): Promise<PrintInfo> {
  const [settings, branch] = await Promise.all([getSettings(), db.branch.findUniqueOrThrow({ where: { id: branchId } })]);
  return {
    storeName: settings.storeName,
    header: settings.receiptHeader,
    footer: settings.receiptFooter,
    branchName: branch.name,
    branchCode: branch.code,
    branchAddress: branch.address,
    branchPhone: branch.phone,
    // Admin Settings → Delivery pickup location; falls back to the branch's own details.
    pickupAddress: settings.pickupAddress || [branch.name, branch.address].filter(Boolean).join(", "),
    pickupLocationUrl: settings.pickupLocationUrl || branch.pickupLocationUrl,
    cashierName,
  };
}
