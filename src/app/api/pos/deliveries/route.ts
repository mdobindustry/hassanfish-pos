import { getCurrentUser } from "@/lib/auth/guard";
import { createDeliveryOrder } from "@/features/delivery/service";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 30;
const CLOCK_SKEW_MS = 1000 * 60 * 10;

/**
 * POST /api/pos/deliveries — receives one delivery order that was taken without internet.
 * Idempotent on the order's client key (a retry after a lost answer never makes a second order).
 * 401 = sign in again (keep it queued); 422 = cannot be accepted as is (shown on the device); 5xx = retry later.
 * Prices: if they changed since the order was taken, it is refused with `pricesChanged` so the
 * staff decide (the slip already printed shows the old amount); nothing is changed silently.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) return json({ ok: false, error: "Bad origin" }, 403);
  const user = await getCurrentUser();
  if (!user) return json({ ok: false, error: "Signed out" }, 401);
  let body: { branchId?: unknown; offlineAt?: unknown } & Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid JSON" }, 400);
  }
  if (typeof body?.branchId !== "string" || !body.branchId) return json({ ok: false, error: "Branch missing." }, 422);
  const at = typeof body.offlineAt === "string" ? new Date(body.offlineAt) : null;
  const now = Date.now();
  if (!at || Number.isNaN(at.getTime())) return json({ ok: false, error: "Order time missing." }, 422);
  if (at.getTime() > now + CLOCK_SKEW_MS) return json({ ok: false, error: "The order time is in the future. Check the device clock." }, 422);
  if (now - at.getTime() > MAX_AGE_MS) return json({ ok: false, error: "The order is older than 30 days and needs a manager." }, 422);
  const res = await createDeliveryOrder(user, body.branchId, body, { offlineAt: at });
  return json(res, res.ok ? 200 : 422);
}
