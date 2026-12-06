import { getCurrentUser } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { getTillCatalog } from "@/features/billing/catalog";
import { getSettings } from "@/features/settings/queries";
import { getTillMenu } from "@/features/menu/queries";

export const dynamic = "force-dynamic";

/**
 * GET /api/pos/catalog — products, categories, the Daily Menu and this branch's prices for the signed-in till.
 * The service worker keeps a copy (network-first) so the till can bill without internet.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !user.branch || (!can(user, "pos.sell", { branchId: user.branch.id }) && !can(user, "order.take", { branchId: user.branch.id }))) {
    return Response.json({ error: "Not signed in at a branch" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const [{ items, categories }, settings, menu] = await Promise.all([getTillCatalog(user.branch.id), getSettings(), getTillMenu()]);
  return Response.json(
    {
      userId: user.id,
      branchId: user.branch.id,
      fetchedAt: new Date().toISOString(),
      items,
      categories,
      menu,
      settings: { taxPercent: settings.taxPercent, rounding: settings.rounding, cashierMaxDiscountPercent: settings.cashierMaxDiscountPercent, taxLabel: settings.taxLabel, blockSaleBeyondStock: settings.blockSaleBeyondStock },
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
