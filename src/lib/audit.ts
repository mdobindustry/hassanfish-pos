import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db/client";

type Tx = Prisma.TransactionClient | typeof db;

export type AuditEntry = {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  branchId?: string | null;
  metadata?: Prisma.InputJsonValue;
};

/** Pass the transaction client when the audited change is part of a transaction. */
export async function writeAudit(entry: AuditEntry, client: Tx = db) {
  await client.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      branchId: entry.branchId ?? null,
      metadata: entry.metadata,
    },
  });
}
