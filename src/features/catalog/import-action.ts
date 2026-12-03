"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db/client";
import { requirePermission } from "@/lib/auth/guard";
import { writeAudit } from "@/lib/audit";
import { parseCsv } from "@/lib/csv";
import { CSV_HEADER, csvRowSchema, type CsvRow } from "./csv";

export type ImportState = { ok?: boolean; message?: string; errors?: string[] };

/**
 * All-or-nothing CSV import: every row is validated first; if any row is wrong nothing is saved.
 * Rows match existing products by code (update) or create new ones. Unknown categories are an
 * error, unless "create missing categories" is ticked (then they are created in file order).
 */
export async function importProductsAction(_prev: ImportState, fd: FormData): Promise<ImportState> {
  const user = await requirePermission("product.manage");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { errors: ["Choose a CSV file."] };
  if (file.size > 2_000_000) return { errors: ["The file is larger than 2 MB."] };
  const rows = parseCsv((await file.text()).replace(/^﻿/, ""));
  const header = rows[0]?.map((h) => h.trim().toLowerCase()) ?? [];
  const missing = CSV_HEADER.filter((h) => !header.includes(h));
  if (missing.length) return { errors: [`Missing column(s): ${missing.join(", ")}. Use Export CSV to get the right layout.`] };
  const body = rows.slice(1).filter((r) => r.some((c) => c.trim()));
  if (body.length === 0) return { errors: ["The file has no product rows."] };
  if (body.length > 2000) return { errors: ["At most 2,000 rows per import."] };

  const createCategories = fd.get("createCategories") === "on";
  const catUrIdx = header.indexOf("category_ur");
  const categories = new Map((await db.category.findMany()).map((c) => [c.name.toLowerCase(), c.id]));
  const newCategories = new Map<string, { name: string; nameUr: string | null }>();
  const errors: string[] = [];
  const parsed: CsvRow[] = [];
  const seenCodes = new Set<string>();
  const seenBarcodes = new Map<string, string>();
  body.forEach((r, i) => {
    const obj = Object.fromEntries(CSV_HEADER.map((h) => [h, r[header.indexOf(h)] ?? ""]));
    const res = csvRowSchema.safeParse(obj);
    const line = i + 2;
    if (!res.success) {
      errors.push(`Row ${line}: ${res.error.issues.map((x) => x.message).join("; ")}`);
      return;
    }
    const row = res.data;
    if (seenCodes.has(row.code)) errors.push(`Row ${line}: code ${row.code} appears twice`);
    seenCodes.add(row.code);
    if (row.category && !categories.has(row.category.toLowerCase())) {
      if (createCategories) {
        if (!newCategories.has(row.category.toLowerCase())) newCategories.set(row.category.toLowerCase(), { name: row.category, nameUr: (catUrIdx >= 0 ? r[catUrIdx]?.trim() : "") || null });
      } else errors.push(`Row ${line}: category “${row.category}” does not exist (add it under Categories, or tick “create missing categories”)`);
    }
    for (const b of row.barcodes) {
      if (seenBarcodes.has(b) && seenBarcodes.get(b) !== row.code) errors.push(`Row ${line}: barcode ${b} is also on ${seenBarcodes.get(b)}`);
      seenBarcodes.set(b, row.code);
    }
    parsed.push(row);
  });
  // Barcodes already used by products that are not the same code in this file.
  const taken = await db.productBarcode.findMany({ where: { code: { in: [...seenBarcodes.keys()] } }, include: { product: { select: { code: true } } } });
  for (const t of taken) if (seenBarcodes.get(t.code) !== t.product.code) errors.push(`Barcode ${t.code} already belongs to product ${t.product.code}`);
  if (errors.length) return { errors: errors.slice(0, 30).concat(errors.length > 30 ? [`…and ${errors.length - 30} more`] : []) };

  let created = 0;
  let updated = 0;
  await db.$transaction(
    async (tx) => {
      let order = ((await tx.category.aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? 0) + 1;
      for (const [key, c] of newCategories) {
        const row = await tx.category.create({ data: { name: c.name.slice(0, 40), nameUr: c.nameUr?.slice(0, 40) ?? null, sortOrder: order++ } });
        categories.set(key, row.id);
      }
      for (const r of parsed) {
        const data = {
          name: r.name,
          nameUr: r.name_ur || null,
          categoryId: r.category ? categories.get(r.category.toLowerCase())! : null,
          unit: r.unit,
          unitLabel: r.unit === "CUSTOM" ? r.unit_label : null,
          price: r.price || null,
          allowDecimal: r.decimal_qty,
          isFavorite: r.favourite,
          isActive: r.active,
        };
        const existing = await tx.product.findUnique({ where: { code: r.code } });
        const prod = existing ? await tx.product.update({ where: { id: existing.id }, data }) : await tx.product.create({ data: { ...data, code: r.code } });
        if (existing) updated++;
        else created++;
        await tx.productBarcode.deleteMany({ where: { productId: prod.id, variantId: null } });
        if (r.barcodes.length) await tx.productBarcode.createMany({ data: r.barcodes.map((code) => ({ code, productId: prod.id })) });
      }
      await writeAudit({ actorId: user.id, action: "product.import", entityType: "Product", metadata: { created, updated, categoriesCreated: newCategories.size } }, tx);
    },
    { timeout: 120000 },
  );
  revalidatePath("/admin/products");
  revalidatePath("/pos");
  return { ok: true, message: `Imported: ${created} new, ${updated} updated${newCategories.size ? `, ${newCategories.size} categor${newCategories.size === 1 ? "y" : "ies"} created` : ""}.` };
}
