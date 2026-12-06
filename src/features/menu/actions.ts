"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/guard";
import { addMenuItem, deleteMenuSection, moveMenuItem, removeMenuItem, saveMenuSection, setMenuPrice, updateMenuItem, type MenuResult } from "./service";

const done = (r: MenuResult) => {
  revalidatePath("/admin/menu");
  revalidatePath("/pos");
  return r;
};

export async function addMenuItemAction(input: { productId: string; variantId: string | null; sectionId: string; label?: string }) {
  return done(await addMenuItem(await requirePermission("menu.manage"), input));
}
export async function updateMenuItemAction(
  id: string,
  patch: {
    sectionId?: string;
    label?: string | null;
    isEnabled?: boolean;
    availableToday?: boolean;
  },
) {
  return done(await updateMenuItem(await requirePermission("menu.manage"), id, patch));
}
export async function moveMenuItemAction(id: string, direction: "up" | "down") {
  return done(await moveMenuItem(await requirePermission("menu.manage"), id, direction));
}
export async function removeMenuItemAction(id: string) {
  return done(await removeMenuItem(await requirePermission("menu.manage"), id));
}
export async function saveMenuSectionAction(input: { id?: string; name: string; nameUr?: string | null; sortOrder: number; isActive: boolean }) {
  return done(await saveMenuSection(await requirePermission("menu.manage"), input));
}
export async function deleteMenuSectionAction(id: string) {
  return done(await deleteMenuSection(await requirePermission("menu.manage"), id));
}
export async function setMenuPriceAction(input: { productId: string; variantId: string | null; price: string }) {
  return done(await setMenuPrice(await requirePermission("menu.manage"), input));
}
