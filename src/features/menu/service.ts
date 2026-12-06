import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";
import { writeAudit } from "@/lib/audit";
import { pktDate } from "@/lib/dates";
import { can, type Actor } from "@/lib/permissions";

export type MenuResult = { ok: true; message?: string } | { ok: false; error: string };
const fail = (error: string): MenuResult => ({ ok: false, error });
const deny = () => fail("You are not allowed to change the menu.");

const nameOf = async (tx: Prisma.TransactionClient, productId: string, variantId: string | null) => {
  const p = await tx.product.findUnique({
    where: { id: productId },
    include: { variants: true },
  });
  const v = variantId ? p?.variants.find((x) => x.id === variantId) : null;
  return p ? (v ? `${p.name} — ${v.name}` : p.name) : productId;
};

/** Gives items in a section the order 10, 20, 30… (keeps "move up / down" simple and stable). */
async function renumber(tx: Prisma.TransactionClient, sectionId: string, ids: string[]) {
  for (let i = 0; i < ids.length; i++)
    await tx.menuItem.update({
      where: { id: ids[i] },
      data: { sortOrder: (i + 1) * 10 },
    });
}

const addSchema = z.object({
  productId: z.string().min(1),
  variantId: z.string().min(1).nullable(),
  sectionId: z.string().min(1),
  label: z.string().trim().max(40).optional(),
});

export async function addMenuItem(actor: Actor, input: unknown): Promise<MenuResult> {
  if (!can(actor, "menu.manage")) return deny();
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) return fail("Choose a product and a menu section.");
  const { productId, variantId, sectionId, label } = parsed.data;
  const [p, section] = await Promise.all([
    db.product.findUnique({
      where: { id: productId },
      include: { variants: true, category: { select: { isActive: true } } },
    }),
    db.menuSection.findUnique({ where: { id: sectionId } }),
  ]);
  if (!section) return fail("That menu section no longer exists. Reload the page.");
  if (!p || !p.isActive || p.archivedAt || (p.category && !p.category.isActive)) return fail("That product is not on sale. Switch it on in Admin → Products first.");
  const activeVariants = p.variants.filter((v) => v.isActive);
  if (variantId && !activeVariants.some((v) => v.id === variantId)) return fail("That option of the product is not on sale.");
  if (!variantId && activeVariants.length) return fail(`“${p.name}” has options: choose one.`);
  const variantKey = variantId ?? "";
  const existing = await db.menuItem.findUnique({
    where: { productId_variantKey: { productId, variantKey } },
    include: { section: true },
  });
  if (existing) return fail(`Already on the menu (in ${existing.section.name}).`);
  await db.$transaction(async (tx) => {
    const last = await tx.menuItem.aggregate({
      where: { sectionId },
      _max: { sortOrder: true },
    });
    const item = await tx.menuItem.create({
      data: {
        productId,
        variantId,
        variantKey,
        sectionId,
        label: label || null,
        sortOrder: (last._max.sortOrder ?? 0) + 10,
        updatedById: actor.id,
      },
    });
    await writeAudit(
      {
        actorId: actor.id,
        action: "menu.add",
        entityType: "MenuItem",
        entityId: item.id,
        metadata: {
          product: await nameOf(tx, productId, variantId),
          section: section.name,
        },
      },
      tx,
    );
  });
  return { ok: true, message: "Added to the menu." };
}

const updateSchema = z.object({
  sectionId: z.string().min(1).optional(),
  label: z.string().trim().max(40).nullable().optional(),
  isEnabled: z.boolean().optional(),
  availableToday: z.boolean().optional(),
});

export async function updateMenuItem(actor: Actor, id: string, input: unknown): Promise<MenuResult> {
  if (!can(actor, "menu.manage")) return deny();
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return fail("Invalid change.");
  const patch = parsed.data;
  const item = await db.menuItem.findUnique({ where: { id } });
  if (!item) return fail("That item is no longer on the menu. Reload the page.");
  const data: Prisma.MenuItemUncheckedUpdateInput = { updatedById: actor.id };
  const changes: Record<string, unknown> = {};
  if (patch.label !== undefined && (patch.label || null) !== item.label) {
    data.label = patch.label || null;
    changes.label = { from: item.label, to: patch.label || null };
  }
  if (patch.isEnabled !== undefined && patch.isEnabled !== item.isEnabled) {
    data.isEnabled = patch.isEnabled;
    changes.enabled = patch.isEnabled;
  }
  if (patch.availableToday !== undefined) {
    const today = pktDate();
    const soldOut = item.soldOutOn === today;
    if (patch.availableToday === soldOut) {
      data.soldOutOn = patch.availableToday ? null : today;
      changes.availableToday = patch.availableToday;
    }
  }
  return db.$transaction(async (tx) => {
    if (patch.sectionId && patch.sectionId !== item.sectionId) {
      const section = await tx.menuSection.findUnique({
        where: { id: patch.sectionId },
      });
      if (!section) return fail("That menu section no longer exists.");
      const last = await tx.menuItem.aggregate({
        where: { sectionId: section.id },
        _max: { sortOrder: true },
      });
      data.sectionId = section.id;
      data.sortOrder = (last._max.sortOrder ?? 0) + 10;
      changes.section = section.name;
    }
    if (Object.keys(changes).length === 0) return { ok: true } as MenuResult;
    await tx.menuItem.update({ where: { id }, data });
    await writeAudit(
      {
        actorId: actor.id,
        action: "menu.update",
        entityType: "MenuItem",
        entityId: id,
        metadata: {
          product: await nameOf(tx, item.productId, item.variantId),
          ...changes,
        },
      },
      tx,
    );
    return { ok: true, message: "Menu updated." } as MenuResult;
  });
}

export async function moveMenuItem(actor: Actor, id: string, direction: "up" | "down"): Promise<MenuResult> {
  if (!can(actor, "menu.manage")) return deny();
  const item = await db.menuItem.findUnique({ where: { id } });
  if (!item) return fail("That item is no longer on the menu. Reload the page.");
  await db.$transaction(async (tx) => {
    const ids = (
      await tx.menuItem.findMany({
        where: { sectionId: item.sectionId },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true },
      })
    ).map((r) => r.id);
    const at = ids.indexOf(id);
    const to = direction === "up" ? at - 1 : at + 1;
    if (at < 0 || to < 0 || to >= ids.length) return;
    [ids[at], ids[to]] = [ids[to], ids[at]];
    await renumber(tx, item.sectionId, ids);
    await tx.menuItem.update({
      where: { id },
      data: { updatedById: actor.id },
    });
  });
  return { ok: true };
}

/** Takes the item off the menu. The product itself, its stock and its sales are not touched. */
export async function removeMenuItem(actor: Actor, id: string): Promise<MenuResult> {
  if (!can(actor, "menu.manage")) return deny();
  const item = await db.menuItem.findUnique({
    where: { id },
    include: { section: true },
  });
  if (!item) return { ok: true, message: "Already removed." };
  await db.$transaction(async (tx) => {
    await tx.menuItem.delete({ where: { id } });
    await writeAudit(
      {
        actorId: actor.id,
        action: "menu.remove",
        entityType: "MenuItem",
        entityId: id,
        metadata: {
          product: await nameOf(tx, item.productId, item.variantId),
          section: item.section.name,
        },
      },
      tx,
    );
  });
  return {
    ok: true,
    message: "Removed from the menu (the product is not deleted).",
  };
}

const sectionSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Enter a name").max(30),
  nameUr: z.string().trim().max(30).nullable().optional(),
  sortOrder: z.coerce.number().int().min(0).max(999),
  isActive: z.boolean(),
});

export async function saveMenuSection(actor: Actor, input: unknown): Promise<MenuResult> {
  if (!can(actor, "menu.manage")) return deny();
  const parsed = sectionSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the section.");
  const { id, ...data } = parsed.data;
  const clash = await db.menuSection.findFirst({
    where: {
      name: { equals: data.name, mode: "insensitive" },
      NOT: id ? { id } : undefined,
    },
  });
  if (clash) return fail(`A section called “${data.name}” exists.`);
  await db.$transaction(async (tx) => {
    const s = id
      ? await tx.menuSection.update({
          where: { id },
          data: { ...data, nameUr: data.nameUr || null },
        })
      : await tx.menuSection.create({
          data: { ...data, nameUr: data.nameUr || null },
        });
    await writeAudit(
      {
        actorId: actor.id,
        action: id ? "menu.section_update" : "menu.section_create",
        entityType: "MenuSection",
        entityId: s.id,
        metadata: data,
      },
      tx,
    );
  });
  return {
    ok: true,
    message: id ? "Section saved." : `Section “${data.name}” added.`,
  };
}

export async function deleteMenuSection(actor: Actor, id: string): Promise<MenuResult> {
  if (!can(actor, "menu.manage")) return deny();
  const s = await db.menuSection.findUnique({
    where: { id },
    include: { _count: { select: { items: true } } },
  });
  if (!s) return { ok: true };
  if (s._count.items > 0) return fail(`Move or remove the ${s._count.items} item(s) in “${s.name}” first.`);
  await db.$transaction(async (tx) => {
    await tx.menuSection.delete({ where: { id } });
    await writeAudit(
      {
        actorId: actor.id,
        action: "menu.section_delete",
        entityType: "MenuSection",
        entityId: id,
        metadata: { name: s.name },
      },
      tx,
    );
  });
  return { ok: true, message: "Section deleted." };
}

/** Quick price change from the menu screen (same rule as Admin → Products: product.manage only). */
export async function setMenuPrice(actor: Actor, input: { productId: string; variantId: string | null; price: string }): Promise<MenuResult> {
  if (!can(actor, "product.manage")) return fail("Only users who can edit products may change prices.");
  const raw = String(input.price ?? "").trim();
  if (raw !== "" && (!/^\d{1,9}(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0)) return fail("Enter a price like 1450 or 1450.50 (empty = price entered at the till).");
  const price = raw === "" ? null : raw;
  return db.$transaction(async (tx) => {
    const p = await tx.product.findUnique({
      where: { id: input.productId },
      include: { variants: true },
    });
    if (!p) return fail("Product not found.");
    if (input.variantId) {
      const v = p.variants.find((x) => x.id === input.variantId);
      if (!v) return fail("That option no longer exists.");
      await tx.productVariant.update({ where: { id: v.id }, data: { price } });
      await writeAudit(
        {
          actorId: actor.id,
          action: "product.price",
          entityType: "Product",
          entityId: p.id,
          metadata: {
            name: `${p.name} — ${v.name}`,
            from: v.price?.toString() ?? null,
            to: price,
            via: "menu",
          },
        },
        tx,
      );
    } else {
      await tx.product.update({ where: { id: p.id }, data: { price } });
      await writeAudit(
        {
          actorId: actor.id,
          action: "product.price",
          entityType: "Product",
          entityId: p.id,
          metadata: {
            name: p.name,
            from: p.price?.toString() ?? null,
            to: price,
            via: "menu",
          },
        },
        tx,
      );
    }
    return { ok: true, message: "Price saved." } as MenuResult;
  });
}
