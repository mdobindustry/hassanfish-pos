import { getCurrentUser } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db/client";
import { buildBackup } from "@/features/data/backup";

export const dynamic = "force-dynamic";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** GET /admin/data/backup[?from=YYYY-MM-DD&to=YYYY-MM-DD&branch=id] → JSON download (Super Admin only). */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || !can(user, "data.manage")) return new Response("Not allowed", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const from = sp.get("from") ?? undefined;
  const to = sp.get("to") ?? undefined;
  const branch = sp.get("branch") || null;
  if ((from && !DAY.test(from)) || (to && !DAY.test(to)) || (branch && branch.length > 40)) return new Response("Bad range", { status: 400 });
  const data = await buildBackup({ from, to, branchId: branch });
  await db.auditLog.create({ data: { actorId: user.id, action: "data.backup", entityType: "Data", metadata: { ...data.scope, ...data.counts } } });
  const stamp = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 16).replace(/[:T]/g, "-");
  const name = from && to ? `hfs-backup-${from}_to_${to}.json` : `hfs-backup-all-${stamp}.json`;
  return new Response(JSON.stringify(data, null, 1), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
