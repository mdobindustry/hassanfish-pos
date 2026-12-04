import { getCurrentUser } from "@/lib/auth/guard";
import { syncOfflineSale } from "@/features/billing/offline-sync";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST /api/pos/sales — receives one sale that was completed offline.
 * Idempotent on the sale's client UUID. 401 = sign in again (keep the sale queued);
 * 422 = the sale cannot be accepted as is (show the reason); 5xx = try again later.
 */
export async function POST(request: Request) {
  // Same-origin only (session cookie is SameSite=Lax; this blocks other sites as well).
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) return json({ ok: false, error: "Bad origin", retryable: false }, 403);
  const user = await getCurrentUser();
  if (!user) return json({ ok: false, error: "Signed out", retryable: true }, 401);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid JSON", retryable: false }, 400);
  }
  const res = await syncOfflineSale(user, body);
  return json(res, res.ok ? 200 : 422);
}
