"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { requirePermission } from "@/lib/auth/guard";
import { writeAudit } from "@/lib/audit";
import { fieldErrorsFrom, type FormState } from "@/lib/form-state";

const opt = (max: number) => z.string().trim().max(max).transform((v) => v || null);

const branchSchema = z.object({
  id: z.string().optional(),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,6}$/, "2–6 letters, e.g. LHR or FSD"),
  name: z.string().trim().min(2, "Enter the branch name").max(80),
  city: z.string().trim().min(2, "Enter the city").max(60),
  address: opt(200),
  phone: z
    .string()
    .trim()
    .max(30)
    .refine((v) => v === "" || /^[+\d][\d\s-]{6,24}$/.test(v), "Enter a valid phone number")
    .transform((v) => v || null),
  managerName: opt(80),
  isActive: z.boolean(),
});

export async function saveBranchAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("branch.manage");
  const parsed = branchSchema.safeParse({
    id: String(fd.get("id") ?? "") || undefined,
    code: fd.get("code") ?? "",
    name: fd.get("name") ?? "",
    city: fd.get("city") ?? "",
    address: fd.get("address") ?? "",
    phone: fd.get("phone") ?? "",
    managerName: fd.get("managerName") ?? "",
    isActive: fd.get("isActive") === "on",
  });
  if (!parsed.success) return { error: "Please fix the highlighted fields.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const d = parsed.data;

  const clash = await db.branch.findFirst({ where: { code: d.code, NOT: d.id ? { id: d.id } : undefined }, select: { id: true } });
  if (clash) return { error: "Please fix the highlighted fields.", fieldErrors: { code: "Another branch already uses this code" } };

  if (d.id) {
    const existing = await db.branch.findUnique({ where: { id: d.id } });
    if (!existing) return { error: "Branch not found." };
    // Receipt numbers already printed with the old code must stay unique and traceable.
    if (existing.code !== d.code && existing.receiptCounter > 0) {
      return { error: "Please fix the highlighted fields.", fieldErrors: { code: "The code cannot change after the first receipt" } };
    }
    const { id, ...data } = d;
    await db.$transaction(async (tx) => {
      await tx.branch.update({ where: { id }, data });
      await writeAudit({ actorId: user.id, action: "branch.update", entityType: "Branch", entityId: id, branchId: id, metadata: { code: d.code, active: d.isActive } }, tx);
    });
    revalidatePath("/admin", "layout");
    return { ok: true, message: "Branch saved." };
  }
  const { id: _omit, ...data } = d;
  void _omit;
  const branch = await db.$transaction(async (tx) => {
    const b = await tx.branch.create({ data });
    await writeAudit({ actorId: user.id, action: "branch.create", entityType: "Branch", entityId: b.id, branchId: b.id, metadata: { code: d.code } }, tx);
    return b;
  });
  revalidatePath("/admin", "layout");
  redirect(`/admin/branches/${branch.id}?saved=1`);
}
