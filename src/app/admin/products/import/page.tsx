import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { Card, PageHeader } from "@/components/ui";
import { CSV_HEADER } from "@/features/catalog/csv";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import products" };

export default async function ImportPage() {
  await requirePermission("product.manage");
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Import products (CSV)" back={{ href: "/admin/products", label: "Products" }} description="Add or update many products at once. Rows are matched by product code." />
      <Card title="How it works">
        <ol className="list-decimal space-y-1 ps-5 text-sm text-ink">
          <li>Click <strong>Export CSV</strong> on the Products page to get a file with the right columns (or start from an empty one).</li>
          <li>Edit it in Excel or Google Sheets and save as CSV.</li>
          <li>Columns: <code className="text-xs">{CSV_HEADER.join(", ")}</code>.</li>
          <li><strong>unit</strong> is one of KG, GRAM, PIECE, PACKET, BOX, DOZEN, CUSTOM. <strong>price</strong> empty = price entered at the till. Several barcodes are separated with <code>|</code>.</li>
          <li>Missing categories can be created automatically (tick the box). If any row has a problem, <strong>nothing</strong> is imported and every problem is listed.</li>
        </ol>
      </Card>
      <Card title="Upload">
        <ImportForm />
      </Card>
    </div>
  );
}
