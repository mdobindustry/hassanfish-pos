import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { SessionUser } from "@/lib/auth/session";
import { db } from "@/lib/db/client";

/** Which sales a user may see: cashiers their own, managers/auditors their branches, Super Admin all. */
export function saleScope(user: SessionUser): Prisma.SaleWhereInput {
  if (user.role === "SUPER_ADMIN") return {};
  if (user.role === "CASHIER" || user.role === "ORDER_TAKER") return { cashierId: user.id, branchId: { in: user.branchIds } };
  return { branchId: { in: user.branchIds } };
}

export async function getSaleForUser(user: SessionUser, id: string) {
  return db.sale.findFirst({
    where: { id, ...saleScope(user) },
    include: {
      items: { orderBy: { sortOrder: "asc" } },
      payments: { orderBy: { createdAt: "asc" } },
      branch: true,
      cashier: { select: { name: true, username: true } },
      voidedBy: { select: { name: true } },
    },
  });
}
export type SaleDetail = NonNullable<Awaited<ReturnType<typeof getSaleForUser>>>;
