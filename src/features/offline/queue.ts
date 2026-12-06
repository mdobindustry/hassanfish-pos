/**
 * Device-side queue of sales completed without internet (IndexedDB), and the sync loop that sends
 * them to POST /api/pos/sales. Pure logic + a storage interface so it can be unit-tested.
 */
import type { OfflineSaleInput } from "@/features/billing/offline-sync";

/** A delivery order taken without internet: the same request the online form sends, plus where/when. */
export type OfflineDeliveryInput = {
  idempotencyKey: string;
  branchId: string;
  /** When the order was taken on the device (ISO). */
  offlineAt: string;
  lines: { productId: string; variantId: string | null; quantity: string; openPrice: string | null }[];
  discount: { type: "AMOUNT" | "PERCENT"; value: string } | null;
  /** Total the customer was told. Removed when the user chooses "send with today's prices". */
  expectedTotal?: string;
  ticketId?: string;
  customer: Record<string, unknown>;
};

export type QueuedSale = {
  id: string; // = the client UUID, the server's idempotency key
  /** Missing on sales queued by older versions of the app. */
  kind?: "sale" | "delivery";
  userId: string;
  branchId: string;
  createdAt: string;
  payload: OfflineSaleInput | OfflineDeliveryInput;
  display: { total: string; items: number; change: string; label?: string };
  status: "pending" | "failed";
  error?: string;
  /** The server refused only because prices changed since the order was taken. */
  pricesChanged?: boolean;
  attempts: number;
  receiptNo?: string;
};

export interface SaleStore {
  all(): Promise<QueuedSale[]>;
  put(s: QueuedSale): Promise<void>;
  remove(id: string): Promise<void>;
}

export type SyncOutcome = { synced: { id: string; receiptNo: string; kind: "sale" | "delivery" }[]; failed: number; stopped?: "offline" | "signed-out" | "server" };

type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

const ENDPOINT = { sale: "/api/pos/sales", delivery: "/api/pos/deliveries" } as const;

/**
 * Sends this user's pending sales and delivery orders one by one (oldest first).
 * - 200 → removed from the device.
 * - 422 (rejected) → kept as "failed" with the reason; not retried automatically.
 * - 401 → stop; they are sent after the same user signs in again.
 * - network error / 5xx → stop; retried later. The server is idempotent, so a retry after a
 *   lost response never duplicates a sale.
 */
export async function syncPending(store: SaleStore, userId: string, fetcher: Fetcher, opts: { includeFailed?: boolean } = {}): Promise<SyncOutcome> {
  const queue = (await store.all()).filter((s) => s.userId === userId && (s.status === "pending" || opts.includeFailed)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const out: SyncOutcome = { synced: [], failed: 0 };
  for (const item of queue) {
    let res: Response;
    try {
      res = await fetcher(ENDPOINT[item.kind ?? "sale"], { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(item.payload), credentials: "same-origin" });
    } catch {
      out.stopped = "offline";
      return out;
    }
    if (res.status === 401) {
      out.stopped = "signed-out";
      return out;
    }
    let body: { ok?: boolean; error?: string; pricesChanged?: boolean; sale?: { receiptNo: string }; order?: { orderNo: string } } = {};
    try {
      body = await res.json();
    } catch {
      /* non-JSON error page */
    }
    const number = body.sale?.receiptNo ?? body.order?.orderNo;
    if (res.ok && body.ok && number) {
      await store.remove(item.id);
      out.synced.push({ id: item.id, receiptNo: number, kind: item.kind ?? "sale" });
    } else if (res.status === 422 || res.status === 400 || res.status === 403) {
      await store.put({ ...item, status: "failed", error: body.error ?? `Rejected (${res.status})`, pricesChanged: !!body.pricesChanged, attempts: item.attempts + 1 });
      out.failed++;
    } else {
      await store.put({ ...item, attempts: item.attempts + 1 });
      out.stopped = "server";
      return out;
    }
  }
  return out;
}

/** In-memory store (tests, and browsers where IndexedDB is unavailable). */
export function memoryStore(initial: QueuedSale[] = []): SaleStore {
  const m = new Map(initial.map((s) => [s.id, s]));
  return {
    all: async () => [...m.values()],
    put: async (s) => void m.set(s.id, s),
    remove: async (id) => void m.delete(id),
  };
}

const DB = "hfs-pos";
const STORE = "pendingSales";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const r = fn(t.objectStore(STORE));
        t.oncomplete = () => {
          db.close();
          resolve(r.result);
        };
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

/** IndexedDB store. Data stays on this device until synced. */
export function idbStore(): SaleStore {
  return {
    all: () => tx<QueuedSale[]>("readonly", (s) => s.getAll() as IDBRequest<QueuedSale[]>),
    put: (v) => tx("readwrite", (s) => s.put(v)).then(() => notify()),
    remove: (id) => tx("readwrite", (s) => s.delete(id)).then(() => notify()),
  };
}

export const QUEUE_EVENT = "hfs-queue-changed";
function notify() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(QUEUE_EVENT));
}

/** A delivery order refused only because prices changed: send it again and let the server use today's prices. */
export async function acceptTodaysPrices(store: SaleStore, id: string) {
  const item = (await store.all()).find((s) => s.id === id);
  if (!item || item.kind !== "delivery") return;
  const { expectedTotal: _old, ...payload } = item.payload as OfflineDeliveryInput;
  void _old;
  await store.put({ ...item, payload, status: "pending", error: undefined, pricesChanged: false });
}
