import Link from "next/link";
import type { SessionUser } from "@/lib/auth/session";
import { can, ROLE_LABEL } from "@/lib/permissions";
import { LogoutButton } from "@/components/pwa/logout-button";
import { InstallApp } from "@/components/pwa/install-app";

const tab = "rounded-lg px-2.5 py-1.5 hover:bg-white/10 aria-[current=page]:bg-white/15 aria-[current=page]:font-semibold";

/** Header of the till screens (billing, delivery orders, bills). */
export function TillHeader({ user, current }: { user: SessionUser & { branch: NonNullable<SessionUser["branch"]> }; current: "pos" | "deliveries" | "sales" | "printer" | "stock" }) {
  return (
    <header className="flex shrink-0 items-center justify-between gap-3 bg-navy-950 px-3 py-2 text-white">
      <div className="flex min-w-0 items-center gap-3">
        <span className="rounded-lg bg-white px-2 py-1">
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
      <nav className="flex shrink-0 items-center gap-0.5 overflow-x-auto text-sm">
        <InstallApp />
        <Link href="/pos" aria-current={current === "pos" ? "page" : undefined} className={tab}>
          Billing
        </Link>
        {can(user, "delivery.view", { branchId: user.branch.id }) && (
          <Link href="/deliveries" aria-current={current === "deliveries" ? "page" : undefined} className={tab}>
            Delivery
          </Link>
        )}
        {can(user, "stock.view", { branchId: user.branch.id }) && (
          <Link href="/stock" aria-current={current === "stock" ? "page" : undefined} className={tab}>
            Stock
          </Link>
        )}
        <Link href="/sales" aria-current={current === "sales" ? "page" : undefined} className={`${tab} hidden sm:block`}>
          Bills
        </Link>
        <Link href="/pos/printer" aria-current={current === "printer" ? "page" : undefined} className={`${tab} hidden md:block`}>
          Printer
        </Link>
        <Link href="/download" className={`${tab} hidden xl:block`}>
          App
        </Link>
        {user.branchIds.length > 1 && (
          <Link href="/branch" className={`${tab} hidden lg:block`}>
            Branch
          </Link>
        )}
        {user.role !== "CASHIER" && (
          <Link href="/admin" className={`${tab} hidden sm:block`}>
            Admin
          </Link>
        )}
        <LogoutButton userId={user.id} className="ms-1 rounded-lg bg-white/10 px-2.5 py-1.5 font-semibold hover:bg-white/20" />
      </nav>
    </header>
  );
}
