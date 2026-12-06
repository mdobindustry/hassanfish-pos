import "server-only";
import { db } from "@/lib/db/client";
import { pktDate } from "@/lib/dates";
import { UNIT_LABEL } from "@/features/catalog/schema";
import { menuKey, type TillMenu } from "./types";

/** The menu every till shows (one menu for all branches; branch availability still applies at the till). */
export async function getTillMenu(): Promise<TillMenu> {
  const day = pktDate();
  const sections = await db.menuSection.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      items: {
        where: { isEnabled: true },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      },
    },
  });
  const entries: TillMenu["entries"] = [];
  const soldOut: string[] = [];
  for (const s of sections) {
    for (const i of s.items) {
      const key = menuKey(i.productId, i.variantId);
      entries.push({ key, sectionId: s.id, label: i.label });
      if (i.soldOutOn === day) soldOut.push(key);
    }
  }
  // "Not available today" also holds for items switched off on the menu (they stay unsellable for the day).
  const hidden = await db.menuItem.findMany({
    where: { isEnabled: false, soldOutOn: day },
    select: { productId: true, variantId: true },
  });
  for (const h of hidden) soldOut.push(menuKey(h.productId, h.variantId));
  return {
    sections: sections.map((s) => ({
      id: s.id,
      name: s.name,
      nameUr: s.nameUr,
    })),
    entries,
    soldOut,
    day,
  };
}

/** Keys (productId|variantKey) that may not be sold today. */
export async function soldOutToday(productIds: string[]): Promise<Map<string, string>> {
  if (productIds.length === 0) return new Map();
  const rows = await db.menuItem.findMany({
    where: { productId: { in: productIds }, soldOutOn: pktDate() },
    select: { productId: true, variantKey: true, label: true },
  });
  return new Map(rows.map((r) => [`${r.productId}|${r.variantKey}`, r.label ?? ""]));
}

export type MenuAdminItem = {
  id: string;
  key: string;
  productId: string;
  variantId: string | null;
  name: string;
  nameUr: string | null;
  code: string;
  label: string | null;
  sortOrder: number;
  isEnabled: boolean;
  soldOutToday: boolean;
  price: string | null;
  unitLabel: string;
  /** Product archived / switched off in the catalogue: it cannot show on the till. */
  offSale: boolean;
  updatedAt: string;
};
export type MenuAdminSection = {
  id: string;
  name: string;
  nameUr: string | null;
  sortOrder: number;
  isActive: boolean;
  items: MenuAdminItem[];
};
/** A product (or variant) that can be put on the menu. */
export type MenuCandidate = {
  key: string;
  productId: string;
  variantId: string | null;
  name: string;
  nameUr: string | null;
  code: string;
  category: string | null;
  price: string | null;
  unitLabel: string;
  onMenu: string | null;
};

export async function getMenuAdmin(): Promise<{
  sections: MenuAdminSection[];
  candidates: MenuCandidate[];
  day: string;
}> {
  const day = pktDate();
  const [sections, products] = await Promise.all([
    db.menuSection.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        items: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
      },
    }),
    db.product.findMany({
      include: {
        variants: { orderBy: { sortOrder: "asc" } },
        category: { select: { name: true, isActive: true } },
      },
      orderBy: { name: "asc" },
    }),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const sectionOf = new Map<string, string>();
  for (const s of sections) for (const i of s.items) sectionOf.set(menuKey(i.productId, i.variantId), s.name);

  const candidates: MenuCandidate[] = [];
  for (const p of products) {
    if (!p.isActive || p.archivedAt || (p.category && !p.category.isActive)) continue;
    const unitLabel = p.unit === "CUSTOM" ? (p.unitLabel ?? "") : UNIT_LABEL[p.unit];
    const base = {
      productId: p.id,
      code: p.code,
      category: p.category?.name ?? null,
      unitLabel,
    };
    const active = p.variants.filter((v) => v.isActive);
    if (active.length === 0)
      candidates.push({
        ...base,
        key: p.id,
        variantId: null,
        name: p.name,
        nameUr: p.nameUr,
        price: p.price?.toString() ?? null,
        onMenu: sectionOf.get(p.id) ?? null,
      });
    for (const v of active) {
      const key = menuKey(p.id, v.id);
      candidates.push({
        ...base,
        key,
        variantId: v.id,
        name: `${p.name} — ${v.name}`,
        nameUr: p.nameUr,
        price: (v.price ?? p.price)?.toString() ?? null,
        onMenu: sectionOf.get(key) ?? null,
      });
    }
  }

  return {
    day,
    candidates,
    sections: sections.map((s) => ({
      id: s.id,
      name: s.name,
      nameUr: s.nameUr,
      sortOrder: s.sortOrder,
      isActive: s.isActive,
      items: s.items.map((i) => {
        const p = byId.get(i.productId);
        const v = i.variantId ? p?.variants.find((x) => x.id === i.variantId) : null;
        const offSale = !p || !p.isActive || !!p.archivedAt || !!(p.category && !p.category.isActive) || (i.variantId ? !v || !v.isActive : (p?.variants.some((x) => x.isActive) ?? false));
        return {
          id: i.id,
          key: menuKey(i.productId, i.variantId),
          productId: i.productId,
          variantId: i.variantId,
          name: p ? (v ? `${p.name} — ${v.name}` : p.name) : "(product deleted)",
          nameUr: p?.nameUr ?? null,
          code: p?.code ?? "",
          label: i.label,
          sortOrder: i.sortOrder,
          isEnabled: i.isEnabled,
          soldOutToday: i.soldOutOn === day,
          price: (v?.price ?? p?.price)?.toString() ?? null,
          unitLabel: p ? (p.unit === "CUSTOM" ? (p.unitLabel ?? "") : UNIT_LABEL[p.unit]) : "",
          offSale,
          updatedAt: i.updatedAt.toISOString(),
        };
      }),
    })),
  };
}
