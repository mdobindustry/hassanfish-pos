"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { pktRange, previewCleanup, runCleanup } from "./cleanup";

export async function previewCleanupAction(input: unknown) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Signed out." };
  return previewCleanup(user, input);
}

export async function runCleanupAction(input: unknown, confirm: unknown) {
  const user = await getCurrentUser();
  if (!user) return { ok: false as const, error: "Signed out." };
  const res = await runCleanup(user, input, confirm);
  if (res.ok) {
    for (const p of ["/admin/data", "/admin/sales", "/admin/deliveries", "/admin/reports", "/admin", "/sales", "/deliveries"]) revalidatePath(p);
  }
  return res;
}

const listSchema = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), branchId: z.string().max(40).nullable(), q: z.string().trim().max(30) });
export type RecordRow = { id: string; kind: "sale" | "delivery"; no: string; createdAt: string; branch: string; total: string; status: string };

/** Invoices and delivery orders in a date range, for choosing what to delete (max 300 of each). */
export async function listRecordsAction(input: unknown): Promise<{ ok: true; rows: RecordRow[]; more: boolean } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user || !can(user, "data.manage")) return { ok: false, error: "Not allowed." };
  const p = listSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Choose the dates." };
  const { from, to, branchId, q } = p.data;
  const base = { createdAt: pktRange(from, to), ...(branchId && { branchId }) };
  const [sales, orders] = await Promise.all([
    db.sale.findMany({ where: { ...base, ...(q && { receiptNo: { contains: q.toUpperCase() } }) }, orderBy: { createdAt: "asc" }, take: 301, select: { id: true, receiptNo: true, createdAt: true, grandTotal: true, status: true, branch: { select: { code: true } } } }),
    db.deliveryOrder.findMany({ where: { ...base, ...(q && { OR: [{ orderNo: { contains: q.toUpperCase() } }, { customerPhone: { contains: q } }] }) }, orderBy: { createdAt: "asc" }, take: 301, select: { id: true, orderNo: true, createdAt: true, grandTotal: true, status: true, branch: { select: { code: true } } } }),
  ]);
  const rows: RecordRow[] = [
    ...sales.slice(0, 300).map((s) => ({ id: s.id, kind: "sale" as const, no: s.receiptNo, createdAt: s.createdAt.toISOString(), branch: s.branch.code, total: s.grandTotal.toFixed(2), status: s.status })),
    ...orders.slice(0, 300).map((o) => ({ id: o.id, kind: "delivery" as const, no: o.orderNo, createdAt: o.createdAt.toISOString(), branch: o.branch.code, total: o.grandTotal.toFixed(2), status: o.status })),
  ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { ok: true, rows, more: sales.length > 300 || orders.length > 300 };
}
