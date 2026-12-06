"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/guard";
import type { ConfirmResult } from "@/components/ui/confirm-button";
import { adjustRaw, cancelIssue, editPurchase, issueRaw, recordPurchase, returnPurchase, saveRawItem, voidPurchase } from "./service";

const SIGNED_OUT = { ok: false as const, error: "Your session ended. Sign in again." };
const refresh = () => {
  revalidatePath("/admin/purchases", "layout");
  revalidatePath("/admin/stock", "layout");
};

export async function recordPurchaseAction(input: unknown) {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await recordPurchase(user, input);
  if (r.ok) refresh();
  return r;
}

export async function editPurchaseAction(id: string, input: unknown) {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await editPurchase(user, id, input);
  if (r.ok) refresh();
  return r;
}

export async function returnPurchaseAction(id: string, input: unknown) {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await returnPurchase(user, id, input);
  if (r.ok) refresh();
  return r;
}

export async function voidPurchaseAction(id: string, reason: string): Promise<ConfirmResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await voidPurchase(user, id, reason);
  if (!r.ok) return r;
  refresh();
  return { ok: true, message: "Purchase cancelled. Its stock was removed." };
}

export async function issueRawAction(input: unknown) {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await issueRaw(user, input);
  if (r.ok) refresh();
  return r;
}

export async function cancelIssueAction(id: string, reason: string): Promise<ConfirmResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await cancelIssue(user, id, reason);
  if (!r.ok) return r;
  refresh();
  return { ok: true, message: "Issue cancelled. Raw stock was put back." };
}

export async function adjustRawAction(itemId: string, input: unknown) {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await adjustRaw(user, itemId, input);
  if (r.ok) refresh();
  return r;
}

export async function saveRawItemAction(id: string, input: unknown) {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await saveRawItem(user, id, input);
  if (r.ok) refresh();
  return r;
}
