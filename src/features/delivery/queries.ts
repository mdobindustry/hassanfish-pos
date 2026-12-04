import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { SessionUser } from "@/lib/auth/session";
import { db } from "@/lib/db/client";

/** Delivery orders a user may see: their branches (Super Admin: all). Cashiers see the whole branch so any till can print the slip when the rider arrives. */
export function deliveryScope(user: SessionUser): Prisma.DeliveryOrderWhereInput {
  return user.role === "SUPER_ADMIN" ? {} : { branchId: { in: user.branchIds } };
}

export async function getDeliveryForUser(user: SessionUser, id: string) {
  return db.deliveryOrder.findFirst({
    where: { id, ...deliveryScope(user) },
    include: { items: { orderBy: { sortOrder: "asc" } }, branch: true, createdBy: { select: { name: true } } },
  });
}
export type DeliveryDetail = NonNullable<Awaited<ReturnType<typeof getDeliveryForUser>>>;
