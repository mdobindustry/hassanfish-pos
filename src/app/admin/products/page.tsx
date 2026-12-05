import { FilterPanel } from "@/components/ui/filter-panel";
import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { Badge, btn, LinkButton, PageHeader, Table, td, th } from "@/components/ui";
import { formatRs } from "@/lib/calculations/money";
import { UNIT_LABEL } from "@/features/catalog/schema";
import { param } from "@/lib/search-params";

export const metadata: Metadata = { title: "Products" };

export default async function ProductsPage({ searchParams }: PageProps<"/admin/products">) {
  await requirePermission("product.manage");
  const sp = await searchParams;
  const q = param(sp, "q", 60);
  const cat = param(sp, "category", 40);
  const show = param(sp, "show", 10) ?? "active";
  const where: Prisma.ProductWhereInput = {
    ...(show === "archived" ? { archivedAt: { not: null } } : { archivedAt: null }),
    ...(cat && { categoryId: cat }),
    ...(q && { OR: [{ name: { contains: q, mode: "insensitive" } }, { code: { contains: q.toUpperCase() } }, { barcodes: { some: { code: q } } }] }),
  };
  const [products, categories] = await Promise.all([
    db.product.findMany({ where, orderBy: [{ category: { sortOrder: "asc" } }, { name: "asc" }], include: { category: true, _count: { select: { variants: { where: { isActive: true } }, barcodes: true } } }, take: 500 }),
    db.category.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);
  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Products"
        description="Prices here are the default for every branch; branches can override them under Branch prices."
        actions={
          <>
            <LinkButton variant="outline" href="/admin/products/import">Import CSV</LinkButton>
            {/* A file download, not a page: a plain link avoids client-side navigation. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/admin/products/export" className={btn("outline")}>Export CSV</a>
            <LinkButton href="/admin/products/new">Add product</LinkButton>
          </>
        }
      />
      <FilterPanel>
      <form className="mb-4 grid gap-2 rounded-2xl border border-line bg-white p-3 sm:grid-cols-[1fr_200px_150px_auto]" role="search">
        <input name="q" defaultValue={q} placeholder="Name, code or barcode" aria-label="Search products" className="h-10 rounded-lg border border-line px-3 text-sm" />
        <select name="category" defaultValue={cat ?? ""} aria-label="Category" className="h-10 rounded-lg border border-line px-2 text-sm">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select name="show" defaultValue={show} aria-label="Show" className="h-10 rounded-lg border border-line px-2 text-sm">
          <option value="active">Current</option>
          <option value="archived">Archived</option>
        </select>
        <button className="h-10 rounded-lg bg-navy-900 px-4 text-sm font-semibold text-white">Filter</button>
      </form>
      </FilterPanel>
      <Table
        head={
          <tr>
            <th className={th}>Product</th>
            <th className={th}>Code</th>
            <th className={th}>Category</th>
            <th className={`${th} text-end`}>Price</th>
            <th className={th}>Barcodes / variants</th>
            <th className={th}>Status</th>
          </tr>
        }
        empty={products.length === 0 ? <p className="p-8 text-center text-sm text-muted">{q || cat ? "No products match." : "No products yet. Add your first product."}</p> : undefined}
      >
        {products.map((p) => (
          <tr key={p.id} className="hover:bg-offwhite">
            <td className={td}>
              <Link href={`/admin/products/${p.id}`} className="font-semibold text-navy-900 hover:underline">{p.name}</Link>
              {p.isFavorite && <span className="ms-1 text-gold" title="Favourite">★</span>}
              {p.nameUr && <span className="block text-xs text-muted" dir="rtl" lang="ur">{p.nameUr}</span>}
            </td>
            <td className={`${td} font-mono text-xs`}>{p.code}</td>
            <td className={td}>{p.category?.name ?? "—"}</td>
            <td className={`${td} text-end tabular-nums`}>
              {p.price ? `${formatRs(p.price.toString())} / ${p.unit === "CUSTOM" ? p.unitLabel : UNIT_LABEL[p.unit]}` : <span className="text-muted">At till</span>}
            </td>
            <td className={`${td} text-muted`}>{p._count.barcodes} / {p._count.variants}</td>
            <td className={td}>{p.archivedAt ? <Badge>Archived</Badge> : p.isActive ? <Badge tone="green">On sale</Badge> : <Badge tone="amber">Hidden</Badge>}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
