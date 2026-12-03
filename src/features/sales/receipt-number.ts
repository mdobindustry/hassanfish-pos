import "server-only";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Issues the next receipt number for a branch, e.g. LHR-000042.
 * Must run inside the sale transaction: the UPDATE takes a row lock on the branch, so two tills
 * finishing a sale at the same moment get consecutive numbers, never the same one. If the sale
 * transaction rolls back, the counter rolls back too (no gaps from failed sales).
 */
export async function nextReceiptNo(tx: Prisma.TransactionClient, branchId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ code: string; receiptCounter: number }[]>`
    UPDATE "Branch" SET "receiptCounter" = "receiptCounter" + 1, "updatedAt" = now()
    WHERE "id" = ${branchId} AND "isActive" = true
    RETURNING "code", "receiptCounter"`;
  const row = rows[0];
  if (!row) throw new Error("BRANCH_NOT_ACTIVE");
  return formatReceiptNo(row.code, Number(row.receiptCounter));
}

export function formatReceiptNo(code: string, n: number): string {
  return `${code}-${String(n).padStart(6, "0")}`;
}
