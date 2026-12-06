"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { checkoutAction } from "@/features/billing/actions";
import { computeBill, settle, validQuantity, type BillDiscount, type PayLine } from "@/features/billing/calc";
import type { SaleSummary } from "@/features/billing/checkout";
import type { TillCategory, TillItem } from "@/features/billing/catalog";
import { d, formatQty, formatRs, type Decimal } from "@/lib/calculations/money";
import type { Num, RoundingRule } from "@/lib/calculations/money";
import { acceptTodaysPrices, idbStore, memoryStore, QUEUE_EVENT, syncPending, type QueuedSale, type SaleStore } from "@/features/offline/queue";
import { CameraScanButton } from "./camera-scanner";
import { DeliveryDialog, DeliveryDone, type DeliveryDoneData } from "@/features/delivery/components/delivery-dialog";
import { ReceiptPaper } from "@/features/printing/papers";
import { PrintButtons } from "@/features/printing/smart-print";
import { escpos, receiptLines, type ReceiptData } from "@/features/printing/receipt-text";
import { METHOD_LABEL, NEW_PAYMENT_METHODS } from "@/lib/payment-methods";
import { Dialog } from "@/components/ui/sheet-dialog";
import { cancelTicketAction, createTicketAction, getTicketAction, openTicketsAction } from "@/features/orders/actions";
import type { TicketView } from "@/features/orders/service";
import { SendDialog, SentScreen, TicketsDialog, ticketNo } from "@/features/orders/components/ticket-ui";
import type { TillMenu } from "@/features/menu/types";
import { pktDate } from "@/lib/dates";

type Line = { id: string; item: TillItem; quantity: string; openPrice: string | null };
type Saved = { lines: { itemKey: string; quantity: string; openPrice: string | null }[]; discount: BillDiscount; key: string; paying: boolean };
type Settings = { taxPercent: number; rounding: RoundingRule; cashierMaxDiscountPercent: number; taxLabel: string; blockSaleBeyondStock?: boolean };
const EMPTY_MENU: TillMenu = { sections: [], entries: [], soldOut: [], day: "" };
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Karachi" });
type Perms = {
  canApplyDiscount: boolean;
  canOverrideDiscount: boolean;
  canDeliver?: boolean;
  /** Billing and payments (cashier). Without it the till is the order taker's screen. */
  canSell?: boolean;
  /** Send orders to the cashier (order tickets). */
  canTakeOrders?: boolean;
};
type Done = ({ kind: "online"; sale: SaleSummary } | { kind: "offline"; ref: string; total: string; change: string }) & { receipt: ReceiptData };
/** Shop/branch/cashier details printed on bills and slips (from the server). */
export type PrintInfo = {
  storeName: string;
  header: string;
  footer: string;
  branchName: string;
  branchCode?: string;
  branchAddress: string | null;
  branchPhone: string | null;
  /** Shop pickup address for delivery slips (Admin Settings, else branch name + address). */
  pickupAddress?: string | null;
  pickupLocationUrl: string | null;
  cashierName: string;
};

const METHODS: { key: PayLine["method"]; label: string }[] = NEW_PAYMENT_METHODS.map((key) => ({ key, label: METHOD_LABEL[key] }));
const uuid = () => crypto.randomUUID();
/** User typing can be "1." or "." — treat anything not yet a number as 0 instead of throwing. */
const num = (v: string | null | undefined) => (v && /^\d+(\.\d+)?$/.test(v) ? v : "0");

export function Till({
  items: initialItems,
  categories: initialCategories,
  menu: initialMenu,
  settings: initialSettings,
  perms,
  userId,
  branchId,
  storageKey,
  printInfo,
}: {
  items: TillItem[];
  categories: TillCategory[];
  /** Daily Menu (Admin → Menu management); the till opens on it. */
  menu?: TillMenu;
  settings: Settings;
  perms: Perms;
  userId: string;
  branchId: string;
  storageKey: string;
  printInfo: PrintInfo;
}) {
  // Catalogue: from the page, then refreshed from /api/pos/catalog (served from the service-worker copy when offline).
  const [catalog, setCatalog] = useState({ items: initialItems, categories: initialCategories, settings: initialSettings, menu: initialMenu ?? EMPTY_MENU, fetchedAt: new Date().toISOString() });
  const { items, categories, menu } = catalog;
  const config = useMemo(
    () => ({
      ...catalog.settings,
      canDiscount: perms.canApplyDiscount && (perms.canOverrideDiscount || catalog.settings.cashierMaxDiscountPercent > 0),
      canOverrideDiscount: perms.canOverrideDiscount,
    }),
    [catalog.settings, perms],
  );
  const loadCatalog = useCallback(async () => {
    try {
      const r = await fetch("/api/pos/catalog", { cache: "no-store", credentials: "same-origin" });
      if (!r.ok) return false;
      const j = await r.json();
      if (j.userId !== userId || j.branchId !== branchId) return false;
      setCatalog((c) => ({ items: j.items, categories: j.categories, settings: j.settings, menu: j.menu ?? c.menu, fetchedAt: typeof j.fetchedAt === "string" ? j.fetchedAt : new Date().toISOString() }));
      return true;
    } catch {
      return false;
    }
  }, [userId, branchId]);

  const byKey = useMemo(() => new Map(items.map((i) => [i.key, i])), [items]);
  const byBarcode = useMemo(() => {
    const m = new Map<string, TillItem>();
    for (const i of items) {
      for (const b of i.barcodes) m.set(b, i);
      m.set(i.code.toUpperCase(), m.get(i.code.toUpperCase()) ?? i);
    }
    return m;
  }, [items]);

  const [lines, setLines] = useState<Line[]>([]);
  const [discount, setDiscount] = useState<BillDiscount>(null);
  const [billKey, setBillKey] = useState<string>(() => uuid());
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [view, setView] = useState<"menu" | "all">(() => ((initialMenu?.entries.length ?? 0) > 0 ? "menu" : "all"));
  const [notice, setNotice] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [editing, setEditing] = useState<{ item: TillItem; lineId?: string; quantity: string; openPrice: string } | null>(null);
  // "pay" = Print bill (shop sale), "deliver" = Deliver order (courier).
  const [modal, setModal] = useState<"discount" | "pay" | "deliver" | null>(null);
  const [mobileCart, setMobileCart] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [deliveryDone, setDeliveryDone] = useState<DeliveryDoneData | null>(null);
  const [online, setOnline] = useState(true);
  const [restored, setRestored] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  // Order taker mode: no billing, the bill is sent to the cashier as an order ticket.
  const canSell = perms.canSell !== false;
  const orderMode = !canSell && !!perms.canTakeOrders;
  const [ticket, setTicket] = useState<TicketView | null>(null);
  const [tickets, setTickets] = useState<TicketView[]>([]);
  const [showTickets, setShowTickets] = useState(false);
  const [sendKind, setSendKind] = useState<"IN_STORE" | "DELIVERY" | null>(null);
  const [sent, setSent] = useState<TicketView | null>(null);

  // ── Restore an unfinished bill after refresh / crash ──
  // Browser storage exists only after hydration, so restoring has to happen in an effect.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const s = JSON.parse(raw) as Saved;
        const restoredLines = s.lines.flatMap((l) => {
          const item = byKey.get(l.itemKey);
          return item ? [{ id: uuid(), item, quantity: l.quantity, openPrice: l.openPrice }] : [];
        });
        if (restoredLines.length) {
          setLines(restoredLines);
          setDiscount(s.discount);
          setBillKey(s.key);
          if (s.paying) setNotice({ tone: "info", text: "This bill was being saved when the page closed. Press Print bill again — it will not be saved twice." });
          else setNotice({ tone: "info", text: "Unfinished bill restored." });
        }
      }
    } catch {
      /* storage unavailable: start empty */
    }
    setRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const persist = useCallback(
    (paying: boolean) => {
      if (!restored) return;
      try {
        if (lines.length === 0) localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, JSON.stringify({ lines: lines.map((l) => ({ itemKey: l.item.key, quantity: l.quantity, openPrice: l.openPrice })), discount, key: billKey, paying } satisfies Saved));
      } catch {
        /* ignore */
      }
    },
    [lines, discount, billKey, storageKey, restored],
  );
  useEffect(() => persist(false), [persist]);

  // ── Connection status and leave-page warning ──
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    on();
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, []);
  // ── Offline queue: sales saved on this device, sent automatically when back online ──
  const store = useMemo<SaleStore>(() => (typeof indexedDB !== "undefined" ? idbStore() : memoryStore()), []);
  const [queue, setQueue] = useState<QueuedSale[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSynced, setLastSynced] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const syncLock = useRef(false);
  const refreshQueue = useCallback(async () => {
    try {
      setQueue((await store.all()).filter((s) => s.userId === userId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    } catch {
      /* IndexedDB blocked */
    }
  }, [store, userId]);
  const syncNow = useCallback(
    async (includeFailed = false) => {
      if (syncLock.current) return;
      syncLock.current = true;
      setSyncing(true);
      try {
        const run = () => syncPending(store, userId, (u, init) => fetch(u, init), { includeFailed });
        // One tab at a time (several open tabs must not send the same sale in parallel; the server would still dedupe).
        const out = navigator.locks ? await navigator.locks.request("hfs-pos-sync", run) : await run();
        if (out.synced.length) setLastSynced(true);
        if (out.synced.length) setNotice({ tone: "info", text: `Synced ${out.synced.length} offline order(s): ${out.synced.map((s) => s.receiptNo).join(", ")}` });
        if (out.failed) setNotice({ tone: "error", text: `${out.failed} offline order(s) could not be synced — tap the queue chip to see why.` });
        if (out.stopped === "signed-out") setNotice({ tone: "error", text: "Sign in again to send the offline orders." });
        if (out.synced.length) void loadCatalog();
      } finally {
        syncLock.current = false;
        setSyncing(false);
        void refreshQueue();
      }
    },
    [store, userId, refreshQueue, loadCatalog],
  );
  // Reading the device queue / starting a sync are effects by nature (browser-only APIs).
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    void refreshQueue();
    if (navigator.onLine) {
      void loadCatalog();
      void syncNow();
    }
    const onOnline = () => {
      void loadCatalog();
      void syncNow();
    };
    const onQueue = () => void refreshQueue();
    window.addEventListener("online", onOnline);
    window.addEventListener(QUEUE_EVENT, onQueue);
    const timer = window.setInterval(() => navigator.onLine && void syncNow(), 60_000);
    // Menu / prices / stock: picked up from the server every 45 s and whenever the till comes back to the front.
    const menuTimer = window.setInterval(() => navigator.onLine && document.visibilityState === "visible" && void loadCatalog(), 45_000);
    const onVisible = () => document.visibilityState === "visible" && navigator.onLine && void loadCatalog();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(menuTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener(QUEUE_EVENT, onQueue);
      window.clearInterval(timer);
    };
  }, [refreshQueue, syncNow, loadCatalog]);
  /* eslint-enable react-hooks/set-state-in-effect */
  // ── Waiting orders from order takers (cashier) ──
  const refreshTickets = useCallback(async () => {
    if (!canSell || !navigator.onLine) return;
    try {
      setTickets(await openTicketsAction());
    } catch {
      /* offline / server busy: keep the last list */
    }
  }, [canSell]);
  useEffect(() => {
    if (!canSell) return;
    // Polling the server for new orders is an effect by nature.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshTickets();
    const timer = window.setInterval(() => void refreshTickets(), 15_000);
    const onFocus = () => void refreshTickets();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [canSell, refreshTickets]);
  const openTicket = (t: TicketView) => {
    if (lines.length && !ticket && !confirm(`Replace the current bill with order ${ticketNo(t.number)}?`)) return;
    const mapped = t.lines.flatMap((l) => {
      const item = byKey.get(l.variantId ? `${l.productId}:${l.variantId}` : l.productId);
      return item ? [{ id: uuid(), item, quantity: l.quantity, openPrice: item.price === null ? l.openPrice : null }] : [];
    });
    setLines(mapped);
    setDiscount(null);
    setBillKey(uuid());
    setTicket(t);
    setShowTickets(false);
    setMobileCart(true);
    setNotice(
      mapped.length < t.lines.length
        ? { tone: "error", text: `Some items of order ${ticketNo(t.number)} are no longer on sale and were left out.` }
        : { tone: "info", text: `Order ${ticketNo(t.number)} from ${t.createdBy} opened. Check it, then Print bill${t.kind === "DELIVERY" ? " or Deliver order" : ""}.` },
    );
  };
  // /pos?ticket=… (from the Orders page) opens that order once the bill is restored.
  const ticketParamDone = useRef(false);
  useEffect(() => {
    if (!restored || ticketParamDone.current || !canSell) return;
    ticketParamDone.current = true;
    const id = new URLSearchParams(window.location.search).get("ticket");
    if (!id) return;
    window.history.replaceState(null, "", "/pos");
    void getTicketAction(id).then((t) => {
      if (t && t.status === "OPEN") openTicket(t);
      else setNotice({ tone: "error", text: "That order was already billed or cancelled." });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, canSell]);

  const pendingCount = queue.filter((q) => q.status === "pending").length;
  const failedCount = queue.length - pendingCount;

  useEffect(() => {
    if (lines.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [lines.length]);

  // Any change to the bill after a failed save gets a fresh key (it is a different bill now).
  const changeBill = (fn: () => void) => {
    fn();
    setBillKey(uuid());
  };

  // "Not available today" marks are for the menu's day only; a menu cached on an earlier day has expired marks.
  const today = pktDate();
  const menuStale = !!menu.day && menu.day !== today;
  const soldOut = useMemo(() => new Set(menu.day === today ? menu.soldOut : []), [menu, today]);
  const menuSections = useMemo(() => {
    const out = menu.sections.map((s) => ({ ...s, items: [] as (TillItem & { menuLabel: string | null })[] }));
    const at = new Map(out.map((s) => [s.id, s]));
    for (const e of menu.entries) {
      const item = byKey.get(e.key);
      if (!item || soldOut.has(e.key)) continue; // not sold at this branch / not available today
      at.get(e.sectionId)?.items.push({ ...item, menuLabel: e.label });
    }
    return out.filter((s) => s.items.length > 0);
  }, [menu, byKey, soldOut]);
  const menuCount = menuSections.reduce((n, s) => n + s.items.length, 0);
  const showMenu = view === "menu" && menuCount > 0;

  // Lines always use the latest catalogue (prices refreshed by "↻" or after a refused sale).
  const live = useMemo(() => lines.map((l) => ({ ...l, item: byKey.get(l.item.key) ?? l.item, gone: !byKey.has(l.item.key), off: soldOut.has(l.item.key) })), [lines, byKey, soldOut]);
  const goneCount = live.filter((l) => l.gone || l.off).length;

  // ── Totals (display; the server recomputes) ──
  const totals = useMemo(
    () => computeBill(live.map((l) => ({ quantity: l.quantity, unitPrice: l.gone ? "0" : (l.item.price ?? l.openPrice ?? "0") })), discount, { taxPercent: config.taxPercent, rounding: config.rounding }),
    [live, discount, config],
  );
  const itemCount = lines.length;

  /** The bill as printed, built on the device (works offline; totals equal the server's, see expectedTotal). */
  const buildReceipt = (receiptNo: string, payments: PayLine[], change: string): ReceiptData => {
    const rs = (v: Num) => formatRs(v, { symbol: false });
    return {
      storeName: printInfo.storeName,
      branchName: printInfo.branchName,
      branchAddress: printInfo.branchAddress,
      branchPhone: printInfo.branchPhone,
      header: printInfo.header,
      footer: printInfo.footer,
      receiptNo,
      dateTime: new Date().toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }),
      cashier: printInfo.cashierName,
      items: live.map((l, i) => ({ name: l.item.name, qty: formatQty(l.quantity), unit: l.item.unit === "CUSTOM" ? ` ${l.item.unitLabel}` : l.item.unitLabel, rate: rs(l.item.price ?? l.openPrice ?? "0"), amount: rs(totals.lineTotals[i]) })),
      subtotal: rs(totals.subtotal),
      discount: totals.discount.greaterThan(0) ? rs(totals.discount) : null,
      tax: totals.tax.greaterThan(0) ? { label: config.taxLabel, amount: rs(totals.tax) } : null,
      rounding: totals.rounding.isZero() ? null : rs(totals.rounding),
      total: rs(totals.grandTotal),
      payments: payments.map((p) => ({ label: METHOD_LABEL[p.method] ?? p.method, amount: rs(d(num(p.amount))) })),
      change: rs(change),
    };
  };

  /** Keeps a finished sale on this device; it is sent by syncNow. */
  const saveOffline = async (payments: PayLine[]) => {
    const payload = {
      id: billKey,
      branchId,
      soldAt: new Date().toISOString(),
      lines: live.map((l) => ({ productId: l.item.productId, variantId: l.item.variantId, quantity: l.quantity, unitPrice: d(l.item.price ?? l.openPrice ?? "0").toFixed(2) })),
      discount,
      taxPercent: config.taxPercent,
      rounding: config.rounding,
      payments: payments.map((p) => ({ ...p, amount: d(p.amount).toFixed(2) })),
      grandTotal: totals.grandTotal.toFixed(2),
    };
    const pay = settle(totals.grandTotal, payments);
    const change = pay.ok ? pay.change.toFixed(2) : "0.00";
    await store.put({ id: billKey, userId, branchId, createdAt: payload.soldAt, payload, display: { total: payload.grandTotal, items: lines.length, change }, status: "pending", attempts: 0 });
    try {
      localStorage.removeItem(storageKey);
    } catch {}
    const ref = billKey.slice(0, 8).toUpperCase();
    setDone({ kind: "offline", ref, total: payload.grandTotal, change, receipt: buildReceipt(`PENDING ${ref}`, payments, change) });
  };


  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((i) => {
      if (!q) {
        if (cat === "fav" && !i.favorite) return false;
        if (cat !== "all" && cat !== "fav" && i.categoryId !== cat) return false;
        return true;
      }
      return i.name.toLowerCase().includes(q) || i.code.toLowerCase().includes(q) || (i.nameUr ?? "").includes(q) || i.barcodes.includes(q);
    });
  }, [items, query, cat]);

  // ── Adding items ──
  /** With "Do not sell more than the stock left" on: the message when `qty` of `item` would be too much. */
  const stockProblem = (item: TillItem, qty: Decimal | string, skipLineId?: string): string | null => {
    if (!config.blockSaleBeyondStock || item.stock == null) return null;
    const onBill = lines.filter((l) => l.item.key === item.key && l.id !== skipLineId).reduce((a, l) => a.plus(l.quantity), d(0));
    const left = d(item.stock);
    if (onBill.plus(qty).lessThanOrEqualTo(left)) return null;
    return left.greaterThan(0) ? `Only ${formatQty(left)} ${item.unitLabel} of ${item.name} left in stock.` : `${item.name} is out of stock.`;
  };
  const addItem = (item: TillItem) => {
    setNotice(null);
    if (soldOut.has(item.key)) {
      setNotice({ tone: "error", text: `${item.name} is not available today.` });
      return;
    }
    if (!item.allowDecimal) {
      const problem = stockProblem(item, "1");
      if (problem) {
        setNotice({ tone: "error", text: problem });
        return;
      }
    }
    if (item.allowDecimal || item.price === null) {
      setEditing({ item, quantity: item.allowDecimal ? "" : "1", openPrice: "" });
      return;
    }
    changeBill(() =>
      setLines((ls) => {
        const same = ls.find((l) => l.item.key === item.key);
        if (same) return ls.map((l) => (l === same ? { ...l, quantity: d(l.quantity).plus(1).toFixed(3) } : l));
        return [...ls, { id: uuid(), item, quantity: "1.000", openPrice: null }];
      }),
    );
  };

  const findByCode = (raw: string) => byBarcode.get(raw.trim()) ?? byBarcode.get(raw.trim().toUpperCase());

  const onSearchEnter = () => {
    const q = query.trim();
    if (!q) return;
    const hit = findByCode(q);
    if (hit) {
      addItem(hit);
      setQuery("");
      return;
    }
    if (filtered.length === 1) {
      addItem(filtered[0]);
      setQuery("");
      return;
    }
    setNotice({ tone: "error", text: /^\d{6,}$/.test(q) ? `Unknown barcode ${q}. Check the product in Admin → Products.` : `No single match for “${q}”. Tap the item below.` });
  };

  // Barcode scanners type very fast and end with Enter. Catch scans even when the search box is not focused.
  // The buffer lives outside renders (the till re-renders while a scan is arriving, e.g. on sync).
  const scan = useRef({ buf: "", last: 0 });
  const onScanned = useRef<(code: string) => void>(() => {});
  useEffect(() => {
    onScanned.current = (code) => {
      const hit = findByCode(code);
      if (hit) addItem(hit);
      else setNotice({ tone: "error", text: `Unknown barcode ${code}.` });
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select, [role=dialog]")) return;
      const st = scan.current;
      const now = Date.now();
      if (now - st.last > 100) st.buf = ""; // scanners type fast; people do not
      st.last = now;
      if (e.key === "Enter" && st.buf.length >= 4) {
        onScanned.current(st.buf);
        st.buf = "";
        e.preventDefault();
      } else if (e.key.length === 1) st.buf += e.key;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Keyboard shortcuts (desktop): F2 search, F4 discount, F9 print bill, F8 deliver order, Esc close.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "F4" && lines.length && config.canDiscount) {
        e.preventDefault();
        setModal("discount");
      } else if (e.key === "F9" && lines.length && !goneCount) {
        e.preventDefault();
        if (canSell) setModal("pay");
        else if (orderMode) setSendKind("IN_STORE");
      } else if (e.key === "F8" && lines.length && !goneCount && (perms.canDeliver || orderMode)) {
        e.preventDefault();
        if (canSell) setModal("deliver");
        else setSendKind("DELIVERY");
      } else if (e.key === "Escape") {
        setModal(null);
        setEditing(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lines.length, config.canDiscount, goneCount, perms.canDeliver, canSell, orderMode]);


  const newBill = () => {
    if (navigator.onLine) void loadCatalog(); // fresh stock figures after a sale
    setLines([]);
    setDiscount(null);
    setBillKey(uuid());
    setDone(null);
    setDeliveryDone(null);
    setNotice(null);
    setModal(null);
    setMobileCart(false);
    setTicket(null);
    setSent(null);
    setSendKind(null);
    void refreshTickets();
    try {
      localStorage.removeItem(storageKey);
    } catch {}
    setTimeout(() => searchRef.current?.focus(), 50);
  };

  if (done) return <DoneScreen done={done} onNew={newBill} />;
  if (deliveryDone) return <DeliveryDone data={deliveryDone} onNew={newBill} />;
  if (sent) return <SentScreen ticket={sent} info={printInfo} onNew={newBill} />;
  const ready = lines.length > 0 && goneCount === 0;

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_400px]">
      {/* ── Products ── */}
      <section className="flex min-h-0 min-w-0 flex-col" aria-label="Products" data-till-ready={restored ? "1" : undefined}>
        <div className="space-y-2 border-b border-line bg-white p-3 [@media(max-height:500px)]:py-2">
          <div className="flex gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Search or scan</span>
              <svg aria-hidden viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                ref={searchRef}
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    onSearchEnter();
                  }
                }}
                placeholder="Search or scan barcode"
                className="h-12 w-full rounded-xl border border-line bg-offwhite ps-10 pe-3 text-base outline-none focus:border-navy-700 focus:bg-white"
                inputMode="search"
                autoComplete="off"
              />
            </label>
            <CameraScanButton
              onCode={(code) => {
                const hit = findByCode(code);
                if (hit) addItem(hit);
                else setNotice({ tone: "error", text: `Unknown barcode ${code}. Check the product in Admin → Products.` });
              }}
            />
            <button
              type="button"
              onClick={async () => setNotice((await loadCatalog()) ? { tone: "info", text: "Products and prices updated." } : { tone: "error", text: "Could not update now (offline?). Using the saved list." })}
              title="Reload products and prices"
              className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-line bg-white text-navy-900 hover:bg-navy-100"
              aria-label="Reload products and prices"
            >
              ↻
            </button>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex shrink-0 rounded-xl border border-line bg-offwhite p-0.5" role="tablist" aria-label="Product view">
              {(
                [
                  ["menu", `Daily menu${menuCount ? ` (${menuCount})` : ""}`],
                  ["all", "All products"],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={(v === "menu") === showMenu}
                  data-testid={`view-${v}`}
                  onClick={() => {
                    setView(v);
                    setQuery("");
                    if (v === "menu" && menuCount === 0) setNotice({ tone: "info", text: "Today's menu is empty. An admin can add products in Admin → Menu management." });
                  }}
                  className="h-9 rounded-lg px-3 text-sm font-bold whitespace-nowrap text-navy-900 aria-selected:bg-navy-900 aria-selected:text-white aria-selected:shadow"
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="ms-auto hidden truncate text-xs text-muted sm:block" data-testid="menu-updated" title="The menu, prices and stock are refreshed automatically">
              Updated {clock(catalog.fetchedAt)}
            </span>
          </div>
          {!showMenu && !query.trim() && (
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Categories">
              {[{ id: "all", name: "All" }, { id: "fav", name: "★ Favourites" }, ...categories].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={cat === c.id}
                  onClick={() => setCat(c.id)}
                  className="h-9 shrink-0 rounded-full border border-line bg-white px-4 text-sm font-semibold whitespace-nowrap text-ink aria-selected:border-navy-900 aria-selected:bg-navy-900 aria-selected:text-white"
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
          <div className={`flex flex-wrap items-center gap-2 text-xs font-semibold ${online && queue.length === 0 && tickets.length === 0 ? "[@media(max-height:500px)]:hidden" : ""}`} aria-live="polite">
            {canSell && (
              <button
                type="button"
                onClick={() => {
                  void refreshTickets();
                  setShowTickets(true);
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${tickets.length ? "animate-pulse bg-amber-400 text-navy-950" : "bg-navy-100 text-navy-900"}`}
                data-testid="waiting-orders"
              >
                🧾 Waiting orders: {tickets.length}
              </button>
            )}
            {orderMode && <span className="rounded-full bg-sky-100 px-2.5 py-1 text-sky-900">Order taking · orders go to the cashier</span>}
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${online ? "bg-emerald-50 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
              <span aria-hidden className={`size-2 rounded-full ${online ? "bg-emerald-500" : "bg-amber-500"}`} />
              {online ? "Online" : "Offline — orders are kept on this device"}
            </span>
            {menuStale && (
              <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-900" data-testid="menu-stale">
                Menu saved on {menu.day} · updates when online
              </span>
            )}
            {queue.length > 0 && (
              <button type="button" onClick={() => setShowQueue(true)} className={`rounded-full px-2.5 py-1 ${failedCount ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"}`} data-testid="sync-chip">
                {pendingCount > 0 && `${pendingCount} pending sync`}
                {pendingCount > 0 && failedCount > 0 && " · "}
                {failedCount > 0 && `${failedCount} sync failed`}
              </button>
            )}
            {queue.length === 0 && online && lastSynced && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800" data-testid="sync-chip">
                ✓ All synced
              </span>
            )}
            {queue.length > 0 && online && (
              <button type="button" disabled={syncing} onClick={() => void syncNow(true)} className="rounded-full bg-navy-900 px-3 py-1 text-white disabled:opacity-50">
                {syncing ? "Syncing…" : "Sync now"}
              </button>
            )}
          </div>
          {notice && (
            <p role={notice.tone === "error" ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-sm font-medium ${notice.tone === "error" ? "bg-red-50 text-red-800" : "bg-sky-50 text-sky-900"}`}>
              {notice.text}
            </p>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
          {items.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line bg-white p-6 text-center text-sm text-muted">No products on sale at this branch yet. Add products in Admin → Products.</p>
          ) : showMenu && !query.trim() ? (
            <div className="space-y-3" data-testid="daily-menu">
              {menuSections.map((sec) => (
                <section key={sec.id} aria-label={sec.name} data-menu-section={sec.name} className="rounded-2xl border border-line bg-white/70 p-2.5 shadow-sm">
                  <h3 className="mb-2 flex items-center gap-2 px-0.5 text-sm font-extrabold tracking-wide text-navy-900 uppercase">
                    <span aria-hidden className="h-4 w-1 rounded-full bg-brand-red" />
                    {sec.name}
                    {sec.nameUr && (
                      <span className="text-xs font-semibold normal-case text-muted" dir="rtl" lang="ur">
                        {sec.nameUr}
                      </span>
                    )}
                    <span className="ms-auto text-xs font-semibold text-muted normal-case">{sec.items.length}</span>
                  </h3>
                  <ul className={`grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 ${orderMode ? "xl:grid-cols-4" : "xl:grid-cols-5"}`}>
                    {sec.items.map((i) => (
                      <li key={i.key}>
                        <ProductCard item={i} label={i.menuLabel} compact big={orderMode} soldOut={false} blockStock={!!config.blockSaleBeyondStock} onAdd={addItem} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted">Nothing matches.</p>
          ) : (
            <ul data-testid="all-products" className={`grid grid-cols-2 sm:grid-cols-3 ${orderMode ? "gap-3 xl:grid-cols-4" : "gap-2 xl:grid-cols-4"}`}>
              {filtered.map((i) => (
                <li key={i.key}>
                  <ProductCard item={i} big={orderMode} soldOut={soldOut.has(i.key)} blockStock={!!config.blockSaleBeyondStock} onAdd={addItem} />
                </li>
              ))}
            </ul>
          )}
        </div>
        {/* ── Phone/tablet: bill summary bar (opens the bill sheet) ── */}
        <div className="shrink-0 border-t border-line bg-white px-3 py-2 shadow-[0_-8px_24px_-14px_rgb(0_0_0/0.3)] lg:hidden">
          <button
            type="button"
            onClick={() => setMobileCart(true)}
            className={`flex h-13 w-full items-center [@media(max-height:500px)]:h-11 justify-between gap-3 rounded-xl px-4 font-bold text-white transition active:scale-[0.99] ${lines.length ? "bg-brand-red shadow-md shadow-brand-red/25" : "bg-navy-900"}`}
          >
            <span className="flex items-center gap-2">
              <span className="grid min-w-7 place-items-center rounded-full bg-white/20 px-1.5 text-sm tabular-nums">{itemCount}</span>{" "}
              <span>item(s) · {orderMode ? "View order" : "View bill"}</span>
            </span>
            <span className="text-lg tabular-nums">{formatRs(totals.grandTotal)} →</span>
          </button>
        </div>
      </section>

      {/* ── Bill (desktop panel / mobile sheet) ── */}
      <section
        aria-label="Current bill"
        className={`${mobileCart ? "fixed inset-0 z-40 flex" : "hidden"} flex-col bg-white pb-safe lg:static lg:pb-0 lg:z-auto lg:flex lg:min-h-0 lg:border-s lg:border-line`}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="font-bold text-navy-900">{orderMode ? "Order" : "Bill"} · {itemCount} item(s)</h2>
          <div className="flex items-center gap-2">
            {lines.length > 0 && (
              <button type="button" onClick={() => confirm(orderMode ? "Clear this order?" : "Clear this bill?") && newBill()} className="text-sm font-semibold text-brand-red hover:underline">
                Clear
              </button>
            )}
            <button type="button" onClick={() => setMobileCart(false)} className="h-10 rounded-lg bg-navy-100 px-3 text-sm font-semibold text-navy-900 lg:hidden">
              ← Add more
            </button>
          </div>
        </div>
        {ticket && (
          <div className="flex items-start justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm" data-testid="ticket-banner">
            <span className="min-w-0">
              <span className="font-bold text-amber-950">
                Order {ticketNo(ticket.number)} · {ticket.kind === "DELIVERY" ? "Delivery" : "In-store"}
              </span>
              <span className="block truncate text-xs text-amber-900">
                by {ticket.createdBy}
                {ticket.customerName ? ` · ${ticket.customerName}` : ""}
                {ticket.customerPhone ? ` · ${ticket.customerPhone}` : ""}
              </span>
              {ticket.note && <span className="block text-xs text-amber-900">Note: {ticket.note}</span>}
            </span>
            <button type="button" onClick={() => setTicket(null)} className="shrink-0 text-xs font-semibold text-amber-900 underline">
              Unlink
            </button>
          </div>
        )}
        <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
          {lines.length === 0 && <li className="p-6 text-center text-sm text-muted">{orderMode ? "Tap products to build the order." : "Scan or tap a product to start."}</li>}
          {live.map((l, idx) => (
            <li key={l.id} className={`flex items-start gap-2 px-4 py-3 ${l.gone || l.off ? "bg-red-50" : ""}`}>
              <button
                type="button"
                className="min-w-0 flex-1 text-start"
                onClick={() => setEditing({ item: l.item, lineId: l.id, quantity: formatQty(l.quantity), openPrice: l.openPrice ?? "" })}
                aria-label={`Edit ${l.item.name}`}
              >
                <span className="block truncate font-semibold text-ink">{l.item.name}</span>
                {l.gone && <span className="block text-xs font-semibold text-brand-red">No longer on sale — remove it</span>}
                {!l.gone && l.off && <span className="block text-xs font-semibold text-brand-red">Not available today — remove it</span>}
                <span className="text-sm text-muted tabular-nums">
                  {formatQty(l.quantity)} {l.item.unitLabel} × {formatRs(l.item.price ?? l.openPrice ?? "0")}
                </span>
              </button>
              <span className="flex flex-col items-end gap-1">
                <span className="font-bold tabular-nums">{formatRs(totals.lineTotals[idx])}</span>
                {!l.item.allowDecimal && !l.gone && (
                  <span className="flex items-center gap-1" aria-label={`Quantity of ${l.item.name}`}>
                    <button
                      type="button"
                      aria-label={`One less ${l.item.name}`}
                      onClick={() => changeBill(() => setLines((ls) => ls.flatMap((x) => (x.id !== l.id ? [x] : d(x.quantity).lessThanOrEqualTo(1) ? [] : [{ ...x, quantity: d(x.quantity).minus(1).toFixed(3) }]))))}
                      className="grid size-9 place-items-center rounded-lg border border-line text-lg font-bold text-navy-900 active:bg-navy-100"
                    >
                      −
                    </button>
                    <span className="min-w-6 text-center text-sm font-bold tabular-nums">{formatQty(l.quantity)}</span>
                    <button
                      type="button"
                      aria-label={`One more ${l.item.name}`}
                      onClick={() => {
                        const problem = stockProblem(l.item, "1");
                        if (problem) return setNotice({ tone: "error", text: problem });
                        changeBill(() => setLines((ls) => ls.map((x) => (x.id === l.id ? { ...x, quantity: d(x.quantity).plus(1).toFixed(3) } : x))));
                      }}
                      className="grid size-9 place-items-center rounded-lg border border-line text-lg font-bold text-navy-900 active:bg-navy-100"
                    >
                      +
                    </button>
                  </span>
                )}
              </span>
              <button type="button" aria-label={`Remove ${l.item.name}`} onClick={() => changeBill(() => setLines((ls) => ls.filter((x) => x.id !== l.id)))} className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-red-50 hover:text-brand-red lg:size-8">
                ✕
              </button>
            </li>
          ))}
        </ul>
        <div className="space-y-1 border-t border-line bg-offwhite px-4 py-3 text-sm">
          <Row label="Subtotal" value={totals.subtotal} />
          {totals.discount.greaterThan(0) && <Row label="Discount" value={totals.discount.negated()} />}
          {totals.tax.greaterThan(0) && <Row label={`${config.taxLabel} ${config.taxPercent}%`} value={totals.tax} />}
          {!totals.rounding.isZero() && <Row label="Rounding" value={totals.rounding} />}
          <div className="flex items-baseline justify-between pt-1">
            <span className="text-base font-bold text-navy-900">Total</span>
            <span className="text-3xl font-extrabold text-navy-900 tabular-nums">{formatRs(totals.grandTotal)}</span>
          </div>
        </div>
        <div className="space-y-2 border-t border-line p-3">
          {orderMode ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!ready}
                onClick={() => setSendKind("IN_STORE")}
                className="flex h-16 flex-col items-center justify-center rounded-xl bg-brand-red px-2 text-white shadow-md shadow-brand-red/20 hover:bg-brand-red-dark disabled:opacity-40"
              >
                <span className="text-lg leading-tight font-extrabold">Send order</span>
                <span className="text-[11px] leading-tight font-semibold opacity-85">In-store · to cashier</span>
              </button>
              <button
                type="button"
                disabled={!ready}
                onClick={() => setSendKind("DELIVERY")}
                className="flex h-16 flex-col items-center justify-center rounded-xl bg-navy-900 px-2 text-white shadow-md shadow-navy-900/20 hover:bg-navy-800 disabled:opacity-40"
              >
                <span className="text-lg leading-tight font-extrabold">Delivery order</span>
                <span className="text-[11px] leading-tight font-semibold opacity-85">Customer details · to cashier</span>
              </button>
            </div>
          ) : (
          <div className={`grid gap-2 ${perms.canDeliver ? "grid-cols-2" : "grid-cols-1"}`}>
            <button
              type="button"
              disabled={!ready}
              onClick={() => setModal("pay")}
              className="flex h-14 flex-col items-center justify-center rounded-lg bg-brand-red px-2 lg:h-12 text-white shadow-md shadow-brand-red/20 hover:bg-brand-red-dark disabled:opacity-40"
            >
              <span className="text-base leading-tight font-extrabold">Print bill</span>
              <span className="text-[11px] leading-tight font-semibold opacity-85">In-store sale<span className="hidden lg:inline"> · F9</span></span>
            </button>
            {perms.canDeliver && (
              <button
                type="button"
                disabled={!ready}
                onClick={() => setModal("deliver")}
                className="flex h-14 flex-col items-center justify-center rounded-lg bg-navy-900 px-2 lg:h-12 text-white shadow-md shadow-navy-900/20 hover:bg-navy-800 disabled:opacity-40"
              >
                <span className="text-base leading-tight font-extrabold">Deliver order</span>
                <span className="text-[11px] leading-tight font-semibold opacity-85">Courier / rider<span className="hidden lg:inline"> · F8</span></span>
              </button>
            )}
          </div>
          )}
          {!orderMode && (
          <button
            type="button"
            disabled={!lines.length || !config.canDiscount}
            onClick={() => setModal("discount")}
            className="h-11 w-full rounded-xl border border-line text-sm font-semibold lg:h-10 text-navy-900 hover:bg-navy-100 disabled:opacity-40"
            title={config.canDiscount ? "Discount (F4)" : "Discounts are not allowed for your account"}
          >
            Discount{totals.discount.greaterThan(0) ? ` (−${formatRs(totals.discount)})` : ""}
          </button>
          )}
        </div>
      </section>


      {showTickets && (
        <TicketsDialog
          tickets={tickets}
          onOpen={openTicket}
          onCancel={async (t) => {
            const r = await cancelTicketAction(t.id);
            if (!r.ok) setNotice({ tone: "error", text: r.error });
            void refreshTickets();
          }}
          onClose={() => setShowTickets(false)}
        />
      )}
      {sendKind && (
        <SendDialog
          kind={sendKind}
          total={totals.grandTotal.toFixed(2)}
          count={itemCount}
          onClose={() => setSendKind(null)}
          onSend={async (c) => {
            let r;
            try {
              r = await createTicketAction({
                idempotencyKey: billKey,
                kind: c.kind,
                lines: live.map((l) => ({ productId: l.item.productId, variantId: l.item.variantId, quantity: l.quantity, openPrice: l.item.price === null ? l.openPrice : null })),
                customerName: c.customerName || undefined,
                customerPhone: c.customerPhone || undefined,
                address: c.kind === "DELIVERY" ? c.address || undefined : undefined,
                note: c.note || undefined,
              });
            } catch {
              return { error: "Not sent — the server could not be reached. Check the internet and press Send again (it will not be sent twice)." };
            }
            if (!r.ok) return { error: r.error, fieldErrors: r.fieldErrors };
            try {
              localStorage.removeItem(storageKey);
            } catch {}
            setSendKind(null);
            setSent(r.ticket);
            return null;
          }}
        />
      )}
      {showQueue && <QueueDialog queue={queue} online={online} syncing={syncing} onSync={() => void syncNow(true)} onAccept={(id) => void acceptTodaysPrices(store, id).then(() => syncNow())} onClose={() => setShowQueue(false)} />}

      {editing && (
        <QtyDialog
          editing={editing}
          onClose={() => setEditing(null)}
          onSave={(quantity, openPrice) => {
            const { item, lineId } = editing;
            const problem = stockProblem(item, quantity, lineId);
            if (problem) return problem;
            changeBill(() =>
              setLines((ls) => (lineId ? ls.map((l) => (l.id === lineId ? { ...l, quantity, openPrice } : l)) : [...ls, { id: uuid(), item, quantity, openPrice }])),
            );
            setEditing(null);
            searchRef.current?.focus();
          }}
        />
      )}
      {modal === "discount" && (
        <DiscountDialog
          subtotal={totals.subtotal}
          current={discount}
          limit={config.canOverrideDiscount ? 100 : config.cashierMaxDiscountPercent}
          onClose={() => setModal(null)}
          onSave={(dsc) => {
            changeBill(() => setDiscount(dsc));
            setModal(null);
          }}
        />
      )}
      {modal === "deliver" && (
        <DeliveryDialog
          total={totals.grandTotal.toFixed(2)}
          online={online}
          onClose={() => setModal(null)}
          lines={live.map((l, i) => ({ name: l.item.name, qty: formatQty(l.quantity), unit: l.item.unitLabel, amount: formatRs(totals.lineTotals[i], { symbol: false }) }))}
          printInfo={printInfo}
          request={{
            idempotencyKey: billKey,
            lines: live.map((l) => ({ productId: l.item.productId, variantId: l.item.variantId, quantity: l.quantity, openPrice: l.item.price === null ? l.openPrice : null })),
            discount,
            expectedTotal: totals.grandTotal.toFixed(2),
            ...(ticket && { ticketId: ticket.id }),
          }}
          prefill={ticket ?? undefined}
          onSaved={(data) => {
            try {
              localStorage.removeItem(storageKey);
            } catch {}
            setModal(null);
            const r = buildReceipt(data.orderNo, [], "0");
            const s = data.slip;
            const pay = s.cod ? "Cash on delivery" : `Paid (${s.paymentMethod})`;
            setDeliveryDone({ ...data, receipt: { ...r, total: s.total, payments: [{ label: pay, amount: s.total }], change: null } });
          }}
          onPricesChanged={() => void loadCatalog()}
          saveOffline={async (customer) => {
            const createdAt = new Date().toISOString();
            const payload = {
              idempotencyKey: billKey,
              branchId,
              offlineAt: createdAt,
              lines: live.map((l) => ({ productId: l.item.productId, variantId: l.item.variantId, quantity: l.quantity, openPrice: l.item.price === null ? l.openPrice : null })),
              discount,
              expectedTotal: totals.grandTotal.toFixed(2),
              ...(ticket && { ticketId: ticket.id }),
              customer,
            };
            await store.put({ id: billKey, kind: "delivery", userId, branchId, createdAt, payload, display: { total: totals.grandTotal.toFixed(2), items: live.length, change: "0", label: `Delivery · ${customer.customerPhone}` }, status: "pending", attempts: 0 });
            return billKey.slice(0, 8).toUpperCase();
          }}
        />
      )}
      {modal === "pay" && (
        <PayDialog
          total={totals.grandTotal}
          online={online}
          onClose={() => setModal(null)}
          onConfirm={async (payments) => {
            if (!navigator.onLine) {
              if (ticket) return "Billing a waiting order needs internet. Check the connection and press Confirm again.";
              await saveOffline(payments);
              return null;
            }
            persist(true);
            let res;
            try {
              res = await checkoutAction({
              idempotencyKey: billKey,
              lines: live.map((l) => ({ productId: l.item.productId, variantId: l.item.variantId, quantity: l.quantity, openPrice: l.item.price === null ? l.openPrice : null })),
              discount,
              payments,
              expectedTotal: totals.grandTotal.toFixed(2),
              ...(ticket && { ticketId: ticket.id }),
              });
            } catch {
              if (ticket) return "No answer from the server. Check the internet and press Confirm again — the bill will not be saved twice.";
              // No answer from the server (connection dropped). Keep the sale on the device; the
              // server is idempotent on this bill's id, so if it was in fact saved it is not saved twice.
              await saveOffline(payments);
              return null;
            }
            if (res.ok) {
              try {
                localStorage.removeItem(storageKey);
              } catch {}
              setDone({ kind: "online", sale: res.sale, receipt: buildReceipt(res.sale.receiptNo, payments, res.sale.changeDue) });
              return null;
            }
            persist(false);
            if (res.pricesChanged) void loadCatalog();
            return res.error;
          }}
        />
      )}
    </div>
  );
}

/** One product tile: one tap adds it to the bill (weight / open-price items ask for the amount). */
function ProductCard({ item: i, label, compact, big, soldOut, blockStock, onAdd }: { item: TillItem; label?: string | null; compact?: boolean; big?: boolean; soldOut: boolean; blockStock: boolean; onAdd: (i: TillItem) => void }) {
  const empty = i.stock != null && Number(i.stock) <= 0;
  const blocked = soldOut || (blockStock && empty);
  return (
    <button
      type="button"
      disabled={blocked}
      data-item={i.key}
      onClick={() => onAdd(i)}
      className={`flex h-full w-full flex-col justify-between rounded-xl border border-line bg-white text-start shadow-sm transition hover:border-navy-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line ${big ? "min-h-28 p-3 text-lg" : compact ? "min-h-[4.75rem] p-2.5" : "min-h-24 p-3"}`}
    >
      <span>
        <span className={`line-clamp-2 font-semibold leading-snug text-navy-900 ${compact ? "text-[0.95rem]" : ""}`}>{label || i.name}</span>
        {i.nameUr && !compact && (
          <span className="mt-0.5 block truncate text-xs text-muted" dir="rtl" lang="ur">
            {i.nameUr}
          </span>
        )}
      </span>
      <span className={`flex items-end justify-between gap-1 ${compact ? "mt-1" : "mt-2"}`}>
        <span className="font-bold text-brand-red tabular-nums">{i.price ? formatRs(i.price) : "Enter price"}</span>
        <span className="text-xs text-muted">/{i.unitLabel}</span>
      </span>
      {soldOut ? (
        <span className="mt-1 text-xs font-semibold text-brand-red">Not available today</span>
      ) : (
        i.stock != null && (
          <span data-stock className={`mt-1 text-xs font-semibold ${empty ? "text-brand-red" : "text-emerald-700"}`}>
            {empty ? "Out of stock" : `${formatQty(i.stock)} ${i.unitLabel} left`}
          </span>
        )
      )}
    </button>
  );
}

function Row({ label, value }: { label: string; value: Decimal }) {
  return (
    <div className="flex justify-between text-muted">
      <span>{label}</span>
      <span className="tabular-nums">{formatRs(value)}</span>
    </div>
  );
}

const keypad = ["7", "8", "9", "4", "5", "6", "1", "2", "3", ".", "0", "⌫"];

function Keypad({ onKey }: { onKey: (k: string) => void }) {
  return (
    <div className="mt-3 grid grid-cols-3 gap-2">
      {keypad.map((k) => (
        <button key={k} type="button" onClick={() => onKey(k)} className="h-14 rounded-xl border border-line bg-offwhite text-xl font-bold text-navy-900 active:bg-navy-100">
          {k}
        </button>
      ))}
    </div>
  );
}

function QtyDialog({ editing, onClose, onSave }: { editing: { item: TillItem; lineId?: string; quantity: string; openPrice: string }; onClose: () => void; onSave: (q: string, openPrice: string | null) => string | null | void }) {
  const { item } = editing;
  const [q, setQ] = useState(editing.quantity);
  const [price, setPrice] = useState(editing.openPrice);
  const [field, setField] = useState<"q" | "p">(item.price === null && editing.quantity ? "p" : "q");
  const [error, setError] = useState("");
  const unitPrice = item.price ?? num(price);
  const valid = validQuantity(q || "0", item.allowDecimal);
  const amount = valid ? d(valid).times(unitPrice) : null;
  const press = (k: string) => {
    const set = field === "q" ? setQ : setPrice;
    set((v) => (k === "⌫" ? v.slice(0, -1) : k === "." && v.includes(".") ? v : (v + k).slice(0, 10)));
    setError("");
  };
  const save = () => {
    const vq = validQuantity(q, item.allowDecimal);
    if (!vq) return setError(item.allowDecimal ? "Enter a weight like 1.75 (max 3 decimals)." : "Enter a whole number.");
    if (item.price === null && !(/^\d{1,9}(\.\d{1,2})?$/.test(price) && d(price).greaterThan(0))) return setError("Enter the price.");
    const problem = onSave(vq, item.price === null ? price : null);
    if (problem) setError(problem);
  };
  return (
    <Dialog title={item.name} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className={`grid gap-3 ${item.price === null ? "grid-cols-2" : ""}`}>
          <label className="text-sm font-semibold">
            {item.allowDecimal ? `Weight (${item.unitLabel})` : `Quantity (${item.unitLabel})`}
            <input
              autoFocus
              value={q}
              onFocus={() => setField("q")}
              onChange={(e) => setQ(e.target.value.replace(/[^\d.]/g, ""))}
              inputMode="decimal"
              className={`mt-1 h-14 w-full rounded-xl border px-4 text-2xl font-bold tabular-nums outline-none ${field === "q" ? "border-navy-900 ring-2 ring-navy-900/15" : "border-line"}`}
            />
          </label>
          {item.price === null && (
            <label className="text-sm font-semibold">
              Price per {item.unitLabel} (Rs)
              <input
                value={price}
                onFocus={() => setField("p")}
                onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))}
                inputMode="decimal"
                className={`mt-1 h-14 w-full rounded-xl border px-4 text-2xl font-bold tabular-nums outline-none ${field === "p" ? "border-navy-900 ring-2 ring-navy-900/15" : "border-line"}`}
              />
            </label>
          )}
        </div>
        <p className="mt-2 text-sm text-muted">
          {formatRs(unitPrice)} / {item.unitLabel}
          {amount && <span className="float-end font-bold text-navy-900">= {formatRs(amount)}</span>}
        </p>
        {error && <p role="alert" className="mt-2 text-sm font-semibold text-brand-red">{error}</p>}
        <Keypad onKey={press} />
        <button type="submit" className="mt-3 h-14 w-full rounded-xl bg-navy-900 text-lg font-bold text-white">
          {editing.lineId ? "Update" : "Add to bill"}
        </button>
      </form>
    </Dialog>
  );
}

function DiscountDialog({ subtotal, current, limit, onClose, onSave }: { subtotal: Decimal; current: BillDiscount; limit: number; onClose: () => void; onSave: (d: BillDiscount) => void }) {
  const [type, setType] = useState<"AMOUNT" | "PERCENT">(current?.type ?? "AMOUNT");
  const [value, setValue] = useState(current?.value ?? "");
  const amount = type === "PERCENT" ? subtotal.times(num(value)).dividedBy(100) : d(num(value));
  const pct = subtotal.isZero() ? d(0) : amount.times(100).dividedBy(subtotal);
  const over = pct.greaterThan(limit);
  return (
    <Dialog title="Discount" onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        {(["AMOUNT", "PERCENT"] as const).map((t) => (
          <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)} className="h-11 rounded-xl border border-line font-semibold aria-pressed:border-navy-900 aria-pressed:bg-navy-900 aria-pressed:text-white">
            {t === "AMOUNT" ? "Rupees" : "Percent"}
          </button>
        ))}
      </div>
      <input autoFocus value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" aria-label="Discount value" className="mt-3 h-14 w-full rounded-xl border border-line px-4 text-2xl font-bold tabular-nums" />
      <p className="mt-2 text-sm text-muted">
        = {formatRs(amount)} ({pct.toFixed(1)}% of {formatRs(subtotal)}). Your limit: {limit}%.
      </p>
      {over && <p role="alert" className="mt-1 text-sm font-semibold text-brand-red">Above your limit. Ask a manager to sign in to give this discount.</p>}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => onSave(null)} className="h-12 rounded-xl border border-line font-semibold">
          Remove discount
        </button>
        <button type="button" disabled={over || !value || amount.lessThanOrEqualTo(0)} onClick={() => onSave({ type, value })} className="h-12 rounded-xl bg-navy-900 font-bold text-white disabled:opacity-40">
          Apply
        </button>
      </div>
    </Dialog>
  );
}

function PayDialog({ total, online, onClose, onConfirm }: { total: Decimal; online: boolean; onClose: () => void; onConfirm: (p: PayLine[]) => Promise<string | null> }) {
  const [payments, setPayments] = useState<(PayLine & { reference?: string })[]>([{ method: "CASH", amount: total.toFixed(2) }]);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const paid = payments.reduce((a, p) => a.plus(num(p.amount)), d(0));
  const due = total.minus(paid);
  const check = settle(total, payments.map((p) => ({ ...p, amount: num(p.amount) })));
  const setPay = (i: number, patch: Partial<PayLine & { reference?: string }>) => setPayments((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const cashIdx = payments.findIndex((p) => p.method === "CASH");
  const quick = [total.toFixed(2), ...[500, 1000, 5000].filter((n) => d(n).greaterThan(total)).map(String)].slice(0, 4);

  const confirm = () =>
    start(async () => {
      setError("");
      try {
        const err = await onConfirm(payments);
        if (err) setError(err);
      } catch {
        setError("Not saved — something went wrong on this device. Press Confirm again; the sale will not be saved twice.");
      }
    });

  return (
    <Dialog title={`Payment · ${formatRs(total)}`} onClose={() => !pending && onClose()}>
      <ul className="space-y-3">
        {payments.map((p, i) => (
          <li key={i} className="rounded-xl border border-line p-3">
            <div className="flex gap-2">
              <select value={p.method} onChange={(e) => setPay(i, { method: e.target.value as PayLine["method"] })} aria-label="Payment method" className="h-11 flex-1 rounded-lg border border-line px-2 font-semibold">
                {METHODS.map((m) => (
                  <option key={m.key} value={m.key}>{m.label}</option>
                ))}
              </select>
              <input value={p.amount} onChange={(e) => setPay(i, { amount: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" aria-label="Amount" className="h-11 w-32 rounded-lg border border-line px-3 text-end text-lg font-bold tabular-nums" />
              {payments.length > 1 && (
                <button type="button" aria-label="Remove payment" onClick={() => setPayments((ps) => ps.filter((_, j) => j !== i))} className="grid size-11 place-items-center rounded-lg text-muted hover:bg-red-50">
                  ✕
                </button>
              )}
            </div>
            {p.method !== "CASH" && (
              <input value={p.reference ?? ""} onChange={(e) => setPay(i, { reference: e.target.value })} placeholder="Reference / last 4 digits (optional)" aria-label="Reference" className="mt-2 h-10 w-full rounded-lg border border-line px-3 text-sm" />
            )}
            {p.method === "CASH" && i === cashIdx && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {quick.map((v) => (
                  <button key={v} type="button" onClick={() => setPay(i, { amount: payments.length > 1 ? d(v).toFixed(2) : v })} className="h-9 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-navy-100">
                    {v === total.toFixed(2) ? "Exact" : formatRs(v)}
                  </button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      {payments.length < 4 && (
        <button
          type="button"
          onClick={() => setPayments((ps) => [...ps, { method: ps.some((p) => p.method === "CASH") ? "EASYPAISA" : "CASH", amount: due.greaterThan(0) ? due.toFixed(2) : "" }])}
          className="mt-2 text-sm font-semibold text-navy-900 hover:underline"
        >
          + Split payment
        </button>
      )}
      <div className="mt-4 rounded-xl bg-offwhite p-3 text-sm">
        <div className="flex justify-between"><span>Received</span><span className="font-semibold tabular-nums">{formatRs(paid)}</span></div>
        {due.greaterThan(0) ? (
          <div className="flex justify-between text-brand-red"><span>Still due</span><span className="font-bold tabular-nums">{formatRs(due)}</span></div>
        ) : (
          <div className="flex justify-between text-lg"><span className="font-bold">Change</span><span className="font-extrabold tabular-nums">{formatRs(due.negated())}</span></div>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">Card, bank and wallet payments are recorded as told by the customer; they are not verified electronically.</p>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{error}</p>}
      {!check.ok && !error && <p className="mt-3 text-sm font-semibold text-brand-red">{check.reason}</p>}
      {!online && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">No internet: the sale is kept on this device and sent automatically later.</p>}
      <button type="button" disabled={!check.ok || pending} onClick={confirm} className="mt-4 h-14 w-full rounded-xl bg-brand-red text-lg font-extrabold text-white disabled:opacity-40">
        {pending ? "Saving…" : online ? "Save & Print" : "Save offline & Print"}
      </button>
    </Dialog>
  );
}

function DoneScreen({ done, onNew }: { done: Done; onNew: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === "F9") onNew();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNew]);
  const offline = done.kind === "offline";
  const total = offline ? done.total : done.sale.grandTotal;
  const change = offline ? done.change : done.sale.changeDue;
  return (
    <div className="grid flex-1 place-items-center p-6">
      <div role="status" className={`w-full max-w-sm rounded-2xl border bg-white p-6 text-center shadow-[var(--shadow-card)] ${offline ? "border-amber-300" : "border-emerald-200"}`}>
        <span aria-hidden className={`mx-auto grid size-14 place-items-center rounded-full text-2xl text-white ${offline ? "bg-amber-500" : "bg-emerald-600"}`}>{offline ? "⇅" : "✓"}</span>
        <p className="mt-3 text-lg font-bold text-navy-900">{offline ? "Sale saved on this device" : "Sale saved"}</p>
        {offline ? (
          <p className="text-sm text-muted">
            Ref <span className="font-mono">{done.ref}</span> · pending sync. The receipt number is given when it reaches the server.
          </p>
        ) : (
          <p className="font-mono text-sm text-muted">{done.sale.receiptNo}</p>
        )}
        <p className="mt-4 text-sm text-muted">Total</p>
        <p className="text-3xl font-extrabold tabular-nums">{formatRs(total)}</p>
        {d(change).greaterThan(0) && <p className="mt-3 rounded-xl bg-amber-50 py-3 text-xl font-extrabold text-amber-900">Change: {formatRs(change)}</p>}
        <PrintButtons
          className="mt-4"
          label="Reprint bill"
          autoPrint
          node={(mm) => <ReceiptPaper data={done.receipt} mm={mm} />}
          bytes={(w, cut) => escpos(receiptLines(done.receipt, w), { cut })}
        />
        {!offline && (
          <a href={`/sales/${done.sale.id}`} className="mt-3 block text-sm font-semibold text-navy-900 underline">
            View bill
          </a>
        )}
        <button type="button" autoFocus onClick={onNew} className="mt-4 h-14 w-full rounded-xl bg-navy-900 text-lg font-bold text-white">
          New bill (Enter)
        </button>
      </div>
    </div>
  );
}

function QueueDialog({ queue, online, syncing, onSync, onAccept, onClose }: { queue: QueuedSale[]; online: boolean; syncing: boolean; onSync: () => void; onAccept: (id: string) => void; onClose: () => void }) {
  return (
    <Dialog title="Orders waiting to sync" onClose={onClose}>
      <p className="text-sm text-muted">Sales and delivery orders made without internet. They stay on this device until the server confirms them, are sent automatically when the connection is back, and are never sent twice.</p>
      <ul className="mt-3 divide-y divide-line rounded-xl border border-line">
        {queue.map((q) => (
          <li key={q.id} className="px-3 py-2 text-sm">
            <div className="flex justify-between gap-2">
              <span>
                <span className="font-mono">{q.id.slice(0, 8).toUpperCase()}</span>
                <span className="ms-2 text-xs font-semibold text-navy-900">{q.display.label ?? "Sale"}</span>
              </span>
              <span className="font-semibold tabular-nums">{formatRs(q.display.total)}</span>
            </div>
            <div className="flex justify-between gap-2 text-xs text-muted">
              <span>{new Date(q.createdAt).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })} · {q.display.items} item(s)</span>
              <span className={q.status === "failed" ? "font-semibold text-brand-red" : "font-semibold text-amber-800"} data-testid="queue-status">{q.status === "failed" ? "Sync failed" : "Pending sync"}</span>
            </div>
            {q.error && <p className="mt-1 text-xs font-semibold text-brand-red">{q.error} — show this to a manager.</p>}
            {q.status === "failed" && q.pricesChanged && (
              <button type="button" disabled={!online || syncing} onClick={() => onAccept(q.id)} className="mt-2 h-10 w-full rounded-lg border border-navy-900 text-sm font-semibold text-navy-900 disabled:opacity-40">
                Send with today&apos;s prices (tell the rider the new amount)
              </button>
            )}
          </li>
        ))}
      </ul>
      <button type="button" disabled={!online || syncing} onClick={onSync} className="mt-4 h-12 w-full rounded-xl bg-navy-900 font-bold text-white disabled:opacity-40">
        {syncing ? "Syncing…" : online ? "Sync now" : "Waiting for internet"}
      </button>
    </Dialog>
  );
}
