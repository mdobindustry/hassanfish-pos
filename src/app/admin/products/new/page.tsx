import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { PageHeader } from "@/components/ui";
import { ProductForm } from "@/features/catalog/components/product-form";

export const metadata: Metadata = { title: "Add product" };

export default async function NewProductPage() {
  await requirePermission("product.manage");
  const categories = await db.category.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } });
  return (
    <div className="max-w-6xl">
      <PageHeader title="Add product" back={{ href: "/admin/products", label: "Products" }} />
      <ProductForm
        categories={categories}
        initial={{ name: "", nameUr: "", code: "", categoryId: "", unit: "KG", unitLabel: "", price: "", allowDecimal: true, isFavorite: false, isActive: true, barcodes: [], variants: [] }}
      />
    </div>
  );
}
