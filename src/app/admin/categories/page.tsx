import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { ActiveBadge, Card, PageHeader, Table, td, th } from "@/components/ui";
import { CategoryForm } from "@/features/catalog/components/category-form";
import { param } from "@/lib/search-params";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage({ searchParams }: PageProps<"/admin/categories">) {
  await requirePermission("category.manage");
  const editId = param(await searchParams, "edit", 40);
  const cats = await db.category.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { products: true } } } });
  const editing = editId ? cats.find((c) => c.id === editId) : undefined;
  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="Categories" description="Tabs at the top of the till, e.g. Fresh Fish, Frozen, Chicken." />
      <Card title={editing ? `Edit “${editing.name}”` : "Add a category"} actions={editing ? <Link href="/admin/categories" className="text-sm font-semibold text-muted hover:text-navy-900">Cancel</Link> : undefined}>
        <CategoryForm key={editing?.id ?? "new"} values={editing ? { id: editing.id, name: editing.name, nameUr: editing.nameUr ?? "", sortOrder: editing.sortOrder, isActive: editing.isActive } : { name: "", nameUr: "", sortOrder: (cats.at(-1)?.sortOrder ?? 0) + 1, isActive: true }} />
      </Card>
      <Table
        head={
          <tr>
            <th className={th}>Order</th>
            <th className={th}>Name</th>
            <th className={th}>Urdu</th>
            <th className={th}>Products</th>
            <th className={th}>Status</th>
          </tr>
        }
        empty={cats.length === 0 ? <p className="p-8 text-center text-sm text-muted">No categories yet.</p> : undefined}
      >
        {cats.map((c) => (
          <tr key={c.id} className="hover:bg-offwhite">
            <td className={td}>{c.sortOrder}</td>
            <td className={td}><Link href={`/admin/categories?edit=${c.id}`} className="font-semibold text-navy-900 hover:underline">{c.name}</Link></td>
            <td className={td} dir="rtl" lang="ur">{c.nameUr}</td>
            <td className={td}>{c._count.products}</td>
            <td className={td}><ActiveBadge active={c.isActive} /></td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
