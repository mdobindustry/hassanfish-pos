import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { d, type Num } from "@/lib/calculations/money";

type Tx = Prisma.TransactionClient;
type Unit = "KG" | "GRAM" | "PIECE" | "PACKET" | "BOX" | "DOZEN" | "CUSTOM";
export type MovementType = "TRANSFER_IN" | "SALE" | "SALE_VOID" | "DELIVERY" | "DELIVERY_CANCEL" | "RETURN" | "ADJUSTMENT" | "SALE_EDIT" | "DELIVERY_EDIT" | "ACCOUNT_ORDER" | "ACCOUNT_ORDER_CANCEL" | "ACCOUNT_ORDER_EDIT" | "RAW_ISSUE";

/** One item's change. `quantity` is signed (+ adds to the branch, − removes) in the product's unit. */
export type MoveLine = { productId: string; variantId: string | null; quantity: Num; name: string; unit: Unit; unitLabel: string | null };

export type MoveContext = {
  branchId: string;
  actorId: string;
  type: MovementType;
  saleId?: string;
  deliveryOrderId?: string;
  transferId?: string;
  returnOfSaleId?: string;
  editId?: string;
  accountOrderId?: string;
  /** Ready stock made from raw (bulk) stock. */
  rawIssueId?: string;
  /** Which edit of an account order this movement belongs to (0 = the original order). */
  revision?: number;
  reason?: string | null;
  /** Time of the movement (an offline sale is stocked at the time it was sold). */
  at?: Date;
};

/**
 * Applies stock changes inside the caller's transaction, so stock moves only if the sale / order /
 * transfer itself is saved. Two lines of the same item are merged; items are locked in a fixed order
 * (no deadlocks between two tills). Returns the new balance per item.
 */
export async function applyMovements(tx: Tx, ctx: MoveContext, lines: MoveLine[]) {
  const merged = new Map<string, MoveLine & { qty: Prisma.Decimal }>();
  for (const l of lines) {
    const key = `${l.productId}|${l.variantId ?? ""}`;
    const prev = merged.get(key);
    if (prev) prev.qty = prev.qty.plus(d(l.quantity));
    else merged.set(key, { ...l, qty: d(l.quantity) });
  }
  const out: { productId: string; variantId: string | null; quantity: string; balanceAfter: string }[] = [];
  for (const key of [...merged.keys()].sort()) {
    const l = merged.get(key)!;
    if (l.qty.isZero()) continue;
    const variantKey = l.variantId ?? "";
    const qty = l.qty.toFixed(3);
    const rows = await tx.$queryRaw<{ quantity: Prisma.Decimal }[]>`
      INSERT INTO "BranchStock" ("id", "branchId", "productId", "variantId", "variantKey", "quantity", "updatedAt")
      VALUES (${randomUUID()}, ${ctx.branchId}, ${l.productId}, ${l.variantId}, ${variantKey}, ${qty}::numeric, now())
      ON CONFLICT ("branchId", "productId", "variantKey")
      DO UPDATE SET "quantity" = "BranchStock"."quantity" + EXCLUDED."quantity", "updatedAt" = now()
      RETURNING "quantity"`;
    const balance = d(rows[0].quantity.toString());
    await tx.stockMovement.create({
      data: {
        branchId: ctx.branchId,
        productId: l.productId,
        variantId: l.variantId,
        variantKey,
        type: ctx.type,
        quantity: qty,
        balanceAfter: balance.toFixed(3),
        name: l.name,
        unit: l.unit,
        unitLabel: l.unitLabel,
        saleId: ctx.saleId ?? null,
        deliveryOrderId: ctx.deliveryOrderId ?? null,
        transferId: ctx.transferId ?? null,
        returnOfSaleId: ctx.returnOfSaleId ?? null,
        editId: ctx.editId ?? null,
        accountOrderId: ctx.accountOrderId ?? null,
        rawIssueId: ctx.rawIssueId ?? null,
        revision: ctx.revision ?? 0,
        reason: ctx.reason ?? null,
        createdById: ctx.actorId,
        ...(ctx.at && { createdAt: ctx.at }),
      },
    });
    out.push({ productId: l.productId, variantId: l.variantId, quantity: qty, balanceAfter: balance.toFixed(3) });
  }
  return out;
}

/** Sold lines → negative movements. */
export const soldLines = (lines: { productId: string | null; variantId: string | null; quantity: Num; name: string; unit: Unit; unitLabel: string | null }[], sign: 1 | -1): MoveLine[] =>
  lines.flatMap((l) => (l.productId ? [{ productId: l.productId, variantId: l.variantId, quantity: d(l.quantity).times(sign), name: l.name, unit: l.unit, unitLabel: l.unitLabel }] : []));
