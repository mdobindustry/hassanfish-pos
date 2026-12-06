import { describe, expect, it } from "vitest";
import { acceptTodaysPrices, memoryStore, syncPending, type OfflineDeliveryInput, type QueuedSale } from "@/features/offline/queue";

const q = (id: string, userId = "u1", createdAt = "2026-12-04T10:00:00.000Z"): QueuedSale => ({
  id,
  userId,
  branchId: "b1",
  createdAt,
  payload: { id } as QueuedSale["payload"],
  display: { total: "100.00", items: 1, change: "0.00" },
  status: "pending",
  attempts: 0,
});
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("offline queue sync", () => {
  it("sends this user's sales oldest first and removes the synced ones", async () => {
    const store = memoryStore([q("b", "u1", "2026-12-04T11:00:00Z"), q("a", "u1", "2026-12-04T10:00:00Z"), q("x", "u2")]);
    const sent: string[] = [];
    const out = await syncPending(store, "u1", async (_u, init) => {
      const id = JSON.parse(String(init.body)).id;
      sent.push(id);
      return reply(200, { ok: true, sale: { receiptNo: `LHR-${id}` } });
    });
    expect(sent).toEqual(["a", "b"]);
    expect(out.synced.map((s) => s.receiptNo)).toEqual(["LHR-a", "LHR-b"]);
    expect((await store.all()).map((s) => s.id)).toEqual(["x"]); // other user's sale untouched
  });

  it("keeps everything when the network is down, and stops on sign-out", async () => {
    const store = memoryStore([q("a"), q("b")]);
    const off = await syncPending(store, "u1", async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(off.stopped).toBe("offline");
    expect(await store.all()).toHaveLength(2);
    const out = await syncPending(store, "u1", async () => reply(401, { ok: false }));
    expect(out.stopped).toBe("signed-out");
    expect(await store.all()).toHaveLength(2);
  });

  it("a rejected sale is kept as failed with the reason and not retried automatically", async () => {
    const store = memoryStore([q("a"), q("b", "u1", "2026-12-04T12:00:00Z")]);
    const out = await syncPending(store, "u1", async (_u, init) =>
      JSON.parse(String(init.body)).id === "a" ? reply(422, { ok: false, error: "Discount above 0% needs a manager." }) : reply(200, { ok: true, sale: { receiptNo: "LHR-2" } }),
    );
    expect(out.failed).toBe(1);
    const [left] = await store.all();
    expect(left).toMatchObject({ id: "a", status: "failed", error: "Discount above 0% needs a manager.", attempts: 1 });
    let calls = 0;
    await syncPending(store, "u1", async () => (calls++, reply(200, { ok: true, sale: { receiptNo: "x" } })));
    expect(calls).toBe(0);
    await syncPending(store, "u1", async () => reply(200, { ok: true, sale: { receiptNo: "x" } }), { includeFailed: true });
    expect(await store.all()).toHaveLength(0);
  });

  it("a lost response is safe: the retry gets the same sale back (server idempotency)", async () => {
    const store = memoryStore([q("a")]);
    const server = new Map<string, string>();
    let drop = true;
    const fetcher = async (_u: string, init: RequestInit) => {
      const id = JSON.parse(String(init.body)).id;
      if (!server.has(id)) server.set(id, `LHR-${server.size + 1}`);
      if (drop) {
        drop = false;
        throw new TypeError("connection reset");
      }
      return reply(200, { ok: true, sale: { receiptNo: server.get(id) } });
    };
    await syncPending(store, "u1", fetcher);
    const out = await syncPending(store, "u1", fetcher);
    expect(server.size).toBe(1);
    expect(out.synced[0].receiptNo).toBe("LHR-1");
    expect(await store.all()).toHaveLength(0);
  });

  it("server errors (5xx) stop the loop and count the attempt", async () => {
    const store = memoryStore([q("a")]);
    const out = await syncPending(store, "u1", async () => new Response("oops", { status: 503 }));
    expect(out.stopped).toBe("server");
    expect((await store.all())[0].attempts).toBe(1);
  });

  it("delivery orders go to the delivery endpoint; the order number comes back; mixed with sales in time order", async () => {
    const del: QueuedSale = { ...q("d1", "u1", "2026-12-04T10:30:00Z"), kind: "delivery", payload: { idempotencyKey: "d1", expectedTotal: "500.00" } as OfflineDeliveryInput };
    const store = memoryStore([q("s1", "u1", "2026-12-04T10:00:00Z"), del]);
    const urls: string[] = [];
    const out = await syncPending(store, "u1", async (u) => {
      urls.push(u);
      return u === "/api/pos/deliveries" ? reply(200, { ok: true, order: { orderNo: "LHR-D00007" } }) : reply(200, { ok: true, sale: { receiptNo: "LHR-000001" } });
    });
    expect(urls).toEqual(["/api/pos/sales", "/api/pos/deliveries"]);
    expect(out.synced).toEqual([
      { id: "s1", receiptNo: "LHR-000001", kind: "sale" },
      { id: "d1", receiptNo: "LHR-D00007", kind: "delivery" },
    ]);
    expect(await store.all()).toEqual([]);
  });

  it("a delivery refused for changed prices stays on the device until the user accepts today's prices", async () => {
    const del: QueuedSale = { ...q("d2"), kind: "delivery", payload: { idempotencyKey: "d2", expectedTotal: "500.00" } as OfflineDeliveryInput };
    const store = memoryStore([del]);
    const out = await syncPending(store, "u1", async () => reply(422, { ok: false, pricesChanged: true, error: "Prices were updated" }));
    expect(out.failed).toBe(1);
    const [kept] = await store.all();
    expect(kept).toMatchObject({ status: "failed", pricesChanged: true });
    await acceptTodaysPrices(store, "d2");
    const [ready] = await store.all();
    expect(ready.status).toBe("pending");
    expect("expectedTotal" in (ready.payload as OfflineDeliveryInput)).toBe(false);
    let body: Record<string, unknown> = {};
    await syncPending(store, "u1", async (_u, init) => {
      body = JSON.parse(String(init.body));
      return reply(200, { ok: true, order: { orderNo: "LHR-D00008" } });
    });
    expect(body.idempotencyKey).toBe("d2");
    expect(await store.all()).toEqual([]);
  });
});
