"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { can } from "@/lib/permissions";
import { createDeliveryOrder, setPickupLocation, updateDeliveryOrder, type DeliveryResult } from "./service";

export async function createDeliveryAction(input: unknown): Promise<DeliveryResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session ended. Sign in again; the order is kept on this device." };
  if (!user.branch) return { ok: false, error: "Choose a branch first." };
  const res = await createDeliveryOrder(user, user.branch.id, input);
  if (res.ok) revalidatePath("/deliveries");
  return res;
}

export async function updateDeliveryAction(id: string, patch: Parameters<typeof updateDeliveryOrder>[2]) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Signed out." };
  const res = await updateDeliveryOrder(user, id, patch);
  if (res.ok) {
    revalidatePath(`/deliveries/${id}`);
    revalidatePath("/deliveries");
    revalidatePath("/admin/deliveries");
  }
  return res;
}

/** Counts slip prints (shown on the order) — printing itself happens on the device. */
export async function slipPrintedAction(id: string) {
  const user = await getCurrentUser();
  if (!user) return;
  const order = await db.deliveryOrder.findUnique({ where: { id }, select: { branchId: true } });
  if (!order || !can(user, "delivery.view", { branchId: order.branchId })) return;
  await db.deliveryOrder.update({ where: { id }, data: { slipPrintCount: { increment: 1 } } });
}

export async function savePickupLocationAction(branchId: string, url: string) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Signed out." };
  const res = await setPickupLocation(user, branchId, url);
  if (res.ok) revalidatePath("/deliveries");
  return res;
}
