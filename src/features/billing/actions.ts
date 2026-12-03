"use server";

import { getCurrentUser } from "@/lib/auth/guard";
import { checkout, type CheckoutResult } from "./checkout";

/** Called by the till. Never throws for business errors; network/server failures surface to the till as "not saved". */
export async function checkoutAction(input: unknown): Promise<CheckoutResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session ended. Sign in again; the bill is kept on this device." };
  if (!user.branch) return { ok: false, error: "Choose a branch first." };
  return checkout(user, user.branch.id, input);
}
