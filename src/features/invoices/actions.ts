"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/guard";
import { editDeliveryOrder, editSale } from "./edit";

export async function editSaleAction(id: string, input: unknown) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Signed out. Sign in again." };
  const res = await editSale(user, id, input);
  if (res.ok) {
    revalidatePath(`/sales/${id}`);
    revalidatePath("/admin/sales");
    revalidatePath("/admin/stock");
  }
  return res;
}

export async function editDeliveryAction(id: string, input: unknown) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Signed out. Sign in again." };
  const res = await editDeliveryOrder(user, id, input);
  if (res.ok) {
    revalidatePath(`/deliveries/${id}`);
    revalidatePath("/admin/deliveries");
    revalidatePath("/admin/stock");
  }
  return res;
}
