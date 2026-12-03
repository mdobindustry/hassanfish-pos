"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { requirePermission } from "@/lib/auth/guard";
import { writeAudit } from "@/lib/audit";
import { can } from "@/lib/permissions";
import { fieldErrorsFrom, type FormState } from "@/lib/form-state";
import { productSchema } from "./schema";

// ─── Categories ──────────────────────────────────────────────

const categorySchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Enter a name").max(40),
  nameUr: z.string().trim().max(40).transform((v) => v || null),
  sortOrder: z.coerce.number().int().min(0).max(999),
  isActive: z.boolean(),
});

export async function saveCategoryAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("category.manage");
  const parsed = categorySchema.safeParse({
    id: String(fd.get("id") ?? "") || undefined,
    name: fd.get("name") ?? "",
    nameUr: fd.get("nameUr") ?? "",
    sortOrder: fd.get("sortOrder") || 0,
    isActive: fd.get("isActive") === "on",
  });
  if (!parsed.success) return { error: "Please fix the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const { id, ...data } = parsed.data;
  const clash = await db.category.findFirst({ where: { name: { equals: data.name, mode: "insensitive" }, NOT: id ? { id } : undefined } });
  if (clash) return { error: "Please fix the highlighted fields.", fieldErrors: { name: "A category with this name exists" } };
  await db.$transaction(async (tx) => {
    const c = id ? await tx.category.update({ where: { id }, data }) : await tx.category.create({ data });
    await writeAudit({ actorId: user.id, action: id ? "category.update" : "category.create", entityType: "Category", entityId: c.id, metadata: { name: c.name } }, tx);
  });
  revalidatePath("/admin/categories");
  revalidatePath("/pos");
  return { ok: true, message: id ? "Category saved." : `Category “${data.name}” added.` };
}

// ─── Products ────────────────────────────────────────────────

export async function saveProductAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("product.manage");
  let raw: unknown;
  try {
    raw = JSON.parse(String(fd.get("product") ?? "{}"));
  } catch {
    return { error: "The form could not be read. Reload the page and try again." };
  }
  const parsed = productSchema.safeParse(raw);
  if (!parsed.success) return { error: "Please fix the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const p = parsed.data;
  const fieldErrors: Record<string, string> = {};

  // Unique code; barcodes unique across the whole catalogue (one barcode → one item, never ambiguous).
  const codeClash = await db.product.findFirst({ where: { code: p.code, NOT: p.id ? { id: p.id } : undefined }, select: { name: true } });
  if (codeClash) fieldErrors.code = `Already used by “${codeClash.name}”`;
  const allCodes = [...p.barcodes, ...p.variants.map((v) => v.barcode).filter(Boolean)];
  const dupInForm = allCodes.find((c, i) => allCodes.indexOf(c) !== i);
  if (dupInForm) fieldErrors.barcodes = `Barcode ${dupInForm} is entered twice`;
  const taken = await db.productBarcode.findMany({ where: { code: { in: allCodes }, NOT: p.id ? { productId: p.id } : undefined }, include: { product: { select: { name: true } } } });
  if (taken.length) fieldErrors.barcodes = `Barcode ${taken[0].code} already belongs to “${taken[0].product.name}”`;
  if (p.categoryId && !(await db.category.findUnique({ where: { id: p.categoryId }, select: { id: true } }))) fieldErrors.categoryId = "Choose a category";
  if (Object.keys(fieldErrors).length) return { error: "Please fix the highlighted fields.", fieldErrors };

  const data = {
    name: p.name,
    nameUr: p.nameUr || null,
    code: p.code,
    categoryId: p.categoryId || null,
    unit: p.unit,
    unitLabel: p.unit === "CUSTOM" ? p.unitLabel : null,
    price: p.price,
    allowDecimal: p.allowDecimal,
    isFavorite: p.isFavorite,
    isActive: p.isActive,
    archivedAt: p.isActive ? null : undefined,
  };

  const saved = await db.$transaction(async (tx) => {
    const before = p.id ? await tx.product.findUnique({ where: { id: p.id }, include: { variants: true } }) : null;
    if (p.id && !before) throw new Error("NOT_FOUND");
    const prod = p.id ? await tx.product.update({ where: { id: p.id }, data }) : await tx.product.create({ data: { ...data, archivedAt: null } });

    // Variants: update by id, create new, deactivate removed (past sales keep their snapshot).
    const keep = new Set<string>();
    for (const [i, v] of p.variants.entries()) {
      const vData = { name: v.name, nameUr: v.nameUr || null, price: v.price, isActive: v.isActive, sortOrder: i };
      const existing = v.id && before?.variants.find((x) => x.id === v.id);
      const row = existing ? await tx.productVariant.update({ where: { id: existing.id }, data: vData }) : await tx.productVariant.create({ data: { ...vData, productId: prod.id } });
      keep.add(row.id);
      (v as { savedId?: string }).savedId = row.id;
    }
    const removed = (before?.variants ?? []).filter((v) => !keep.has(v.id) && v.isActive).map((v) => v.id);
    if (removed.length) await tx.productVariant.updateMany({ where: { id: { in: removed } }, data: { isActive: false } });

    // Barcodes: replace this product's set.
    await tx.productBarcode.deleteMany({ where: { productId: prod.id } });
    const rows = [
      ...p.barcodes.map((code) => ({ code, productId: prod.id, variantId: null })),
      ...p.variants.filter((v) => v.barcode).map((v) => ({ code: v.barcode, productId: prod.id, variantId: (v as { savedId?: string }).savedId ?? null })),
    ];
    if (rows.length) await tx.productBarcode.createMany({ data: rows });

    const priceChanged = before && String(before.price ?? "") !== String(p.price ?? "") ? { from: before.price?.toString() ?? null, to: p.price } : undefined;
    await writeAudit(
      { actorId: user.id, action: p.id ? (priceChanged ? "product.price_change" : "product.update") : "product.create", entityType: "Product", entityId: prod.id, metadata: { code: p.code, ...(priceChanged && { price: priceChanged }) } },
      tx,
    );
    return prod;
  });
  revalidatePath("/admin/products");
  revalidatePath("/pos");
  if (!p.id) redirect(`/admin/products/${saved.id}?saved=1`);
  return { ok: true, message: "Product saved. The till shows the change on its next refresh." };
}

export async function archiveProductAction(fd: FormData) {
  const user = await requirePermission("product.manage");
  const id = String(fd.get("id") ?? "");
  const restore = fd.get("restore") === "1";
  await db.$transaction(async (tx) => {
    await tx.product.update({ where: { id }, data: restore ? { archivedAt: null, isActive: true } : { archivedAt: new Date(), isActive: false } });
    await writeAudit({ actorId: user.id, action: restore ? "product.restore" : "product.archive", entityType: "Product", entityId: id }, tx);
  });
  revalidatePath("/admin/products");
  revalidatePath("/pos");
}

// ─── Branch prices ───────────────────────────────────────────

const branchPriceSchema = z.object({
  branchId: z.string(),
  rows: z
    .array(
      z.object({
        productId: z.string(),
        variantKey: z.string(),
        price: z
          .string()
          .trim()
          .refine((v) => v === "" || /^\d{1,9}(\.\d{1,2})?$/.test(v), "Invalid price")
          .transform((v) => (v === "" ? null : v)),
        isAvailable: z.boolean(),
      }),
    )
    .max(5000),
});

/** Saves branch price overrides / availability. Empty price = use the catalogue price. */
export async function saveBranchPricesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  let raw: unknown;
  try {
    raw = JSON.parse(String(fd.get("payload") ?? "{}"));
  } catch {
    return { error: "The form could not be read." };
  }
  const parsed = branchPriceSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid data" };
  const { branchId, rows } = parsed.data;
  const user = await requirePermission("branchPrice.edit");
  if (!can(user, "branchPrice.edit", { branchId })) redirect("/denied");

  const existing = await db.branchPrice.findMany({ where: { branchId } });
  const key = (pid: string, vk: string) => `${pid}|${vk}`;
  const map = new Map(existing.map((e) => [key(e.productId, e.variantKey), e]));
  let changed = 0;
  await db.$transaction(async (tx) => {
    for (const r of rows) {
      const e = map.get(key(r.productId, r.variantKey));
      const same = e ? String(e.price ?? "") === String(r.price ?? "") && e.isAvailable === r.isAvailable : r.price === null && r.isAvailable;
      if (same) continue;
      changed++;
      if (r.price === null && r.isAvailable) {
        if (e) await tx.branchPrice.delete({ where: { id: e.id } }); // back to catalogue default
      } else {
        await tx.branchPrice.upsert({
          where: { branchId_productId_variantKey: { branchId, productId: r.productId, variantKey: r.variantKey } },
          update: { price: r.price, isAvailable: r.isAvailable },
          create: { branchId, productId: r.productId, variantKey: r.variantKey, price: r.price, isAvailable: r.isAvailable },
        });
      }
    }
    if (changed) await writeAudit({ actorId: user.id, action: "branch.prices_update", entityType: "Branch", entityId: branchId, branchId, metadata: { rows: changed } }, tx);
  }, { timeout: 30000 });
  revalidatePath("/pos");
  return { ok: true, message: changed ? `Saved ${changed} change(s).` : "No changes." };
}
