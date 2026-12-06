import Link from "next/link";
import type { SessionUser } from "@/lib/auth/session";
import { can, ROLE_LABEL } from "@/lib/permissions";
import { LogoutButton } from "@/components/pwa/logout-button";
import { InstallApp } from "@/components/pwa/install-app";
import { MenuButton, MobileNav, type MobileTab } from "@/components/layout/mobile-nav";
import type { NavItem } from "@/components/layout/admin-nav";

const tab = "rounded-lg px-2.5 py-1.5 hover:bg-white/10 aria-[current=page]:bg-white/15 aria-[current=page]:font-semibold";

type Current = "pos" | "deliveries" | "sales" | "printer" | "stock" | "orders";

/**
 * Header of the till screens (billing, delivery orders, bills, stock).
 * Phones/tablets: compact bar with a menu button + bottom tab bar (Billing, Delivery, Bills, Stock, More).
 * From 1024px: every link in the header.
 */
export function TillHeader({ user, current }: { user: SessionUser & { branch: NonNullable<SessionUser["branch"]> }; current: Current }) {
  const b = { branchId: user.branch.id };
  const canDelivery = can(user, "delivery.view", b);
  const canStock = can(user, "stock.view", b);
  const canSell = can(user, "pos.sell", b);
  const canOrders = can(user, "order.take", b) || canSell;
  const canBills = can(user, "sales.view", b);
  const isAdmin = can(user, "admin.view");
  const at = (c: Current) => (current === c ? "page" : undefined);

  const items: NavItem[] = [
    { href: "/pos", label: canSell ? "Billing (new sale)" : "New order", icon: "pos", group: "Till" },
    ...(canOrders ? [{ href: "/orders", label: canSell ? "Waiting orders" : "My orders", icon: "content", group: "Till" }] : []),
    ...(canDelivery ? [{ href: "/deliveries", label: "Delivery orders", icon: "truck", group: "Till" }] : []),
    ...(canBills ? [{ href: "/sales", label: "Today's bills", icon: "receipt", group: "Till" }] : []),
    ...(canStock
      ? [
          { href: "/stock", label: "Branch stock", icon: "boxes", group: "Stock" },
          { href: "/stock/history", label: "Stock history", icon: "audit", group: "Stock" },
        ]
      : []),
    { href: "/pos/printer", label: "Printer setup", icon: "printer", group: "Device" },
    { href: "/download", label: "Download app", icon: "download", group: "Device" },
    ...(user.branchIds.length > 1 ? [{ href: "/branch", label: "Switch branch", icon: "swap", group: "Device" }] : []),
    ...(isAdmin ? [{ href: "/admin", label: "Admin panel", icon: "overview", group: "Admin" }] : []),
  ];
  const tabs: MobileTab[] = [
    { href: "/pos", label: canSell ? "Billing" : "New order", icon: "pos" },
    ...(canOrders ? [{ href: "/orders", label: canSell ? "Orders" : "My orders", icon: "content" }] : []),
    ...(canDelivery ? [{ href: "/deliveries", label: "Delivery", icon: "truck" }] : []),
    ...(canBills ? [{ href: "/sales", label: "Bills", icon: "receipt" }] : []),
    ...(canStock ? [{ href: "/stock", label: "Stock", icon: "boxes", match: ["/stock/history"] }] : []),
  ].slice(0, 4);

  return (
    <>
      <header className="flex shrink-0 items-center justify-between gap-2 bg-navy-950 px-3 py-2 text-white print:hidden" style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="shrink-0 rounded-lg bg-white px-2 py-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-small.webp" alt="Hassan Fish Store" width={155} height={112} className="h-7 w-auto" />
          </span>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-bold">{user.branch.name}</p>
            <p className="truncate text-xs text-white/60">
              {user.name} · {ROLE_LABEL[user.role]}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 lg:hidden">
          <InstallApp className="hidden rounded-lg bg-white/10 px-2.5 py-2 text-sm font-semibold text-white sm:block" />
          <MenuButton className="grid size-11 place-items-center rounded-xl hover:bg-white/10 active:bg-white/15" />
        </div>
        <nav aria-label="Till" className="hidden shrink-0 items-center gap-0.5 text-sm lg:flex">
          <InstallApp />
          <Link href="/pos" aria-current={at("pos")} className={tab}>
            {canSell ? "Billing" : "New order"}
          </Link>
          {canOrders && (
            <Link href="/orders" aria-current={at("orders")} className={tab}>
              {canSell ? "Orders" : "My orders"}
            </Link>
          )}
          {canDelivery && (
            <Link href="/deliveries" aria-current={at("deliveries")} className={tab}>
              Delivery
            </Link>
          )}
          {canStock && (
            <Link href="/stock" aria-current={at("stock")} className={tab}>
              Stock
            </Link>
          )}
          {canBills && (
            <Link href="/sales" aria-current={at("sales")} className={tab}>
              Bills
            </Link>
          )}
          <Link href="/pos/printer" aria-current={at("printer")} className={tab}>
            Printer
          </Link>
          <Link href="/download" className={`${tab} hidden xl:block`}>
            App
          </Link>
          {user.branchIds.length > 1 && (
            <Link href="/branch" className={tab}>
              Branch
            </Link>
          )}
          {isAdmin && (
            <Link href="/admin" className={tab}>
              Admin
            </Link>
          )}
          <LogoutButton userId={user.id} className="ms-1 rounded-lg bg-white/10 px-2.5 py-1.5 font-semibold hover:bg-white/20" />
        </nav>
      </header>
      <MobileNav items={items} tabs={tabs} user={{ id: user.id, name: user.name, roleLabel: ROLE_LABEL[user.role], branchName: user.branch.name }} extra={<InstallApp className="h-11 w-full rounded-xl bg-navy-900 text-sm font-semibold text-white" />} />
    </>
  );
}
