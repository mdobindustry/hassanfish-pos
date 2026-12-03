import { getCurrentUser } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { toCsv } from "@/lib/csv";
import { CSV_HEADER } from "@/features/catalog/csv";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !can(user, "product.manage")) return new Response("Forbidden", { status: 403 });
  const products = await db.product.findMany({ where: { archivedAt: null }, orderBy: { code: "asc" }, include: { category: true, barcodes: { where: { variantId: null } } } });
  const csv = toCsv([
    [...CSV_HEADER],
    ...products.map((p) => [p.code, p.name, p.nameUr ?? "", p.category?.name ?? "", p.unit, p.unitLabel ?? "", p.price?.toString() ?? "", p.allowDecimal ? "yes" : "no", p.isFavorite ? "yes" : "no", p.isActive ? "yes" : "no", p.barcodes.map((b) => b.code).join("|")]),
  ]);
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="hfs-pos-products-${stamp}.csv"`, "Cache-Control": "no-store" } });
}
