import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { archiveProductAction } from "@/features/catalog/actions";
import { btn, Notice, PageHeader } from "@/components/ui";
import { ProductForm } from "@/features/catalog/components/product-form";
import { param } from "@/lib/search-params";

export const metadata: Metadata = { title: "Edit product" };

export default async function EditProductPage({ params, searchParams }: PageProps<"/admin/products/[id]">) {
  await requirePermission("product.manage");
  const { id } = await params;
  const [p, categories] = await Promise.all([
    db.product.findUnique({ where: { id }, include: { variants: { orderBy: { sortOrder: "asc" } }, barcodes: true, _count: { select: { items: true } } } }),
    db.category.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!p) notFound();
  return (
    <div className="max-w-6xl">
      <PageHeader
        title={p.name}
        back={{ href: "/admin/products", label: "Products" }}
        description={`${p._count.items} sale line(s). Changing the price never changes past receipts.`}
        actions={
          <form action={archiveProductAction}>
            <input type="hidden" name="id" value={p.id} />
            {p.archivedAt && <input type="hidden" name="restore" value="1" />}
            <button className={btn(p.archivedAt ? "outline" : "danger")}>{p.archivedAt ? "Restore" : "Archive"}</button>
          </form>
        }
      />
      {param(await searchParams, "saved") && <Notice>Product added.</Notice>}
      {p.archivedAt && <Notice tone="info">Archived: hidden from the till and the product list. Past sales are kept.</Notice>}
      <ProductForm
        categories={categories}
        initial={{
          id: p.id,
          name: p.name,
          nameUr: p.nameUr ?? "",
          code: p.code,
          categoryId: p.categoryId ?? "",
          unit: p.unit,
          unitLabel: p.unitLabel ?? "",
          price: p.price?.toString() ?? "",
          allowDecimal: p.allowDecimal,
          isFavorite: p.isFavorite,
          isActive: p.isActive,
          barcodes: p.barcodes.filter((b) => !b.variantId).map((b) => b.code),
          variants: p.variants.map((v) => ({ id: v.id, name: v.name, nameUr: v.nameUr ?? "", price: v.price?.toString() ?? "", barcode: p.barcodes.find((b) => b.variantId === v.id)?.code ?? "", isActive: v.isActive })),
        }}
      />
    </div>
  );
}
