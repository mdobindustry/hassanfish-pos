"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db/client";
import { requirePermission } from "@/lib/auth/guard";
import { writeAudit } from "@/lib/audit";
import { fieldErrorsFrom, type FormState } from "@/lib/form-state";
import { settingsSchema } from "./schema";

export async function saveSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.manage");
  const parsed = settingsSchema.safeParse({
    storeName: fd.get("storeName"),
    storeNameUr: fd.get("storeNameUr"),
    receiptHeader: fd.get("receiptHeader"),
    receiptFooter: fd.get("receiptFooter"),
    rounding: fd.get("rounding"),
    cashierMaxDiscountPercent: Number(fd.get("cashierMaxDiscountPercent") ?? 0),
    taxPercent: Number(fd.get("taxPercent") ?? 0),
    taxLabel: fd.get("taxLabel"),
    defaultPaper: fd.get("defaultPaper"),
    pickupAddress: fd.get("pickupAddress") ?? "",
    pickupLocationUrl: fd.get("pickupLocationUrl") ?? "",
    blockSaleBeyondStock: fd.get("blockSaleBeyondStock") === "on",
  });
  if (!parsed.success) return { error: "Please fix the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  await db.$transaction(async (tx) => {
    await tx.setting.upsert({ where: { key: "pos" }, update: { value: parsed.data }, create: { key: "pos", value: parsed.data } });
    await writeAudit({ actorId: user.id, action: "settings.update", entityType: "Setting", entityId: "pos", metadata: parsed.data }, tx);
  });
  revalidatePath("/", "layout");
  return { ok: true, message: "Settings saved." };
}
