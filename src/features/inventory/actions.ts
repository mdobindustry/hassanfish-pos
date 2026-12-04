"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/guard";
import { adjustStock, assignStock, returnItems, setReorderLevel, voidSale } from "./service";

const refresh = () => {
  revalidatePath("/admin/stock", "layout");
  revalidatePath("/stock", "layout");
};

export async function assignStockAction(input: unknown) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Signed out." };
  const r = await assignStock(user, input);
  if (r.ok) refresh();
  return r;
}

export async function adjustStockAction(input: unknown) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Signed out." };
  const r = await adjustStock(user, input);
  if (r.ok) refresh();
  return r;
}

export async function reorderLevelAction(input: { branchId: string; productId: string; variantId: string | null; level: string }) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Signed out." };
  const r = await setReorderLevel(user, input);
  if (r.ok) refresh();
  return r;
}

export async function voidSaleAction(saleId: string, reason: string) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Signed out." };
  const r = await voidSale(user, saleId, reason);
  if (r.ok) {
    revalidatePath(`/sales/${saleId}`);
    revalidatePath("/sales");
    revalidatePath("/admin/sales");
    refresh();
  }
  return r;
}

export async function returnItemsAction(input: { saleId: string } & Record<string, unknown>) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Signed out." };
  const r = await returnItems(user, input);
  if (r.ok) {
    revalidatePath(`/sales/${input.saleId}`);
    revalidatePath("/admin/sales");
    refresh();
  }
  return r;
}
