import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { PageHeader } from "@/components/ui";
import { BranchPricesForm, type PriceRow } from "@/features/catalog/components/branch-prices-form";
import { UNIT_LABEL } from "@/features/catalog/schema";
import { param } from "@/lib/search-params";

export const metadata: Metadata = { title: "Branch prices" };

export default async function BranchPricesPage({ searchParams }: PageProps<"/admin/prices">) {
  const user = await requirePermission("branchPrice.edit");
  const branches = await db.branch.findMany({ where: { id: { in: user.branchIds }, isActive: true }, orderBy: { name: "asc" } });
  const wanted = param(await searchParams, "branch", 40);
  const branch = branches.find((b) => b.id === wanted) ?? branches.find((b) => b.id === user.branch?.id) ?? branches[0];
  if (!branch) return <PageHeader title="Branch prices" description="No branch available." />;
  const [products, overrides] = await Promise.all([
    db.product.findMany({ where: { archivedAt: null }, orderBy: [{ category: { sortOrder: "asc" } }, { name: "asc" }], include: { category: true, variants: { where: { isActive: true }, orderBy: { sortOrder: "asc" } } } }),
    db.branchPrice.findMany({ where: { branchId: branch.id } }),
  ]);
  const ov = new Map(overrides.map((o) => [`${o.productId}|${o.variantKey}`, o]));
  const rows: PriceRow[] = products.flatMap((p) => {
    const unit = p.unit === "CUSTOM" ? (p.unitLabel ?? "") : UNIT_LABEL[p.unit];
    const make = (variantKey: string, label: string, base: string | null): PriceRow => {
      const o = ov.get(`${p.id}|${variantKey}`);
      return { productId: p.id, variantKey, label, category: p.category?.name ?? "—", unit, basePrice: base, price: o?.price?.toString() ?? "", isAvailable: o?.isAvailable ?? true };
    };
    return p.variants.length ? p.variants.map((v) => make(v.id, `${p.name} — ${v.name}`, (v.price ?? p.price)?.toString() ?? null)) : [make("", p.name, p.price?.toString() ?? null)];
  });
  return (
    <div className="max-w-5xl">
      <PageHeader title="Branch prices" description="Leave the branch price empty to use the catalogue price. Untick Available when an item is out of stock at this branch." />
      {branches.length > 1 && (
        <nav className="mb-4 flex flex-wrap gap-2" aria-label="Branch">
          {branches.map((b) => (
            <Link key={b.id} href={`/admin/prices?branch=${b.id}`} aria-current={b.id === branch.id ? "page" : undefined} className="rounded-full border border-line bg-white px-4 py-1.5 text-sm font-semibold aria-[current=page]:border-navy-900 aria-[current=page]:bg-navy-900 aria-[current=page]:text-white">
              {b.name}
            </Link>
          ))}
        </nav>
      )}
      <BranchPricesForm key={branch.id} branchId={branch.id} rows={rows} />
    </div>
  );
}
