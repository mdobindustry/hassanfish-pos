import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { can, ROLE_LABEL, type Permission } from "@/lib/permissions";
import { LogoutButton } from "@/components/pwa/logout-button";
import { AdminNav, type NavItem } from "@/components/layout/admin-nav";
import { MobileNav, type MobileTab } from "@/components/layout/mobile-nav";

const NAV: (NavItem & { permission: Permission })[] = [
  { href: "/admin", label: "Overview", icon: "overview", permission: "admin.view" },
  { href: "/pos", label: "POS Billing", icon: "pos", permission: "pos.sell", group: "Selling" },
  { href: "/admin/sales", label: "Sales", icon: "receipt", permission: "sales.view", group: "Selling" },
  { href: "/admin/deliveries", label: "Delivery orders", icon: "truck", permission: "delivery.view", group: "Selling" },
  { href: "/admin/accounts", label: "Hotel & restaurant accounts", icon: "hotel", permission: "accounts.view", group: "Accounts" },
  { href: "/admin/accounts/reports", label: "Account reports", icon: "ledger", permission: "accounts.view", group: "Accounts" },
  { href: "/admin/menu", label: "Menu management", icon: "menu", permission: "menu.manage", group: "Catalogue" },
  { href: "/admin/products", label: "Products", icon: "products", permission: "product.manage", group: "Catalogue" },
  { href: "/admin/categories", label: "Categories", icon: "categories", permission: "category.manage", group: "Catalogue" },
  { href: "/admin/prices", label: "Branch prices", icon: "tag", permission: "branchPrice.edit", group: "Catalogue" },
  { href: "/admin/reports", label: "Reports & analytics", icon: "chart", permission: "reports.view", group: "Reports" },
  { href: "/admin/stock", label: "Branch stock", icon: "boxes", permission: "stock.view", group: "Stock" },
  { href: "/admin/stock/assign", label: "Assign stock", icon: "plus", permission: "stock.transfer", group: "Stock" },
  { href: "/admin/stock/history", label: "Stock history", icon: "audit", permission: "stock.view", group: "Stock" },
  { href: "/admin/purchases", label: "Bulk purchase & raw stock", icon: "cart", permission: "purchase.view", group: "Bulk purchase" },
  { href: "/admin/purchases/new", label: "Record purchase", icon: "plus", permission: "purchase.manage", group: "Bulk purchase" },
  { href: "/admin/purchases/issue", label: "Issue / convert stock", icon: "swap", permission: "purchase.manage", group: "Bulk purchase" },
  { href: "/admin/purchases/report", label: "Purchase reports", icon: "chart", permission: "purchase.view", group: "Bulk purchase" },
  { href: "/admin/branches", label: "Branches", icon: "branches", permission: "branch.manage", group: "Business" },
  { href: "/admin/users", label: "Users & cashiers", icon: "users", permission: "user.manage", group: "Business" },
  { href: "/admin/settings", label: "Settings", icon: "settings", permission: "settings.manage", group: "System" },
  { href: "/admin/audit", label: "Audit log", icon: "audit", permission: "audit.view", group: "System" },
  { href: "/admin/data", label: "Data & backup", icon: "database", permission: "data.manage", group: "System" },
  { href: "/download", label: "Download App", icon: "download", permission: "admin.view", group: "System" },
];

/** Bottom tabs on phones/tablets: the screens used most, in this order, if the user may open them. */
const TAB_ORDER: (MobileTab & { permission: Permission })[] = [
  { href: "/admin", label: "Home", icon: "overview", permission: "admin.view" },
  { href: "/admin/sales", label: "Sales", icon: "receipt", permission: "sales.view" },
  { href: "/admin/deliveries", label: "Delivery", icon: "truck", permission: "delivery.view" },
  { href: "/admin/accounts", label: "Accounts", icon: "hotel", permission: "accounts.view", match: ["/admin/accounts/reports"] },
  { href: "/admin/reports", label: "Reports", icon: "chart", permission: "reports.view" },
  { href: "/admin/stock", label: "Stock", icon: "boxes", permission: "stock.view", match: ["/admin/stock/assign", "/admin/stock/history", "/admin/stock/adjust"] },
  { href: "/admin/products", label: "Products", icon: "products", permission: "product.manage" },
];

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const user = await requirePermission("admin.view");
  const items = NAV.filter((n) => can(user, n.permission)).map(({ href, label, icon, group }) => ({ href, label, icon, group }));
  const tabs = TAB_ORDER.filter((t) => can(user, t.permission)).slice(0, 4).map(({ href, label, icon, match }) => ({ href, label, icon, match }));
  const canSell = can(user, "pos.sell");
  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <MobileNav
        items={items}
        tabs={tabs}
        user={{ id: user.id, name: user.name, roleLabel: ROLE_LABEL[user.role], branchName: user.branch?.name }}
        topBar={{ subtitle: user.branch ? `${user.branch.name} · Admin` : "Administration" }}
        quick={canSell ? { href: "/pos", label: "New sale" } : undefined}
      />
      <aside className="hidden border-e border-line bg-white print:hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-60 lg:shrink-0 lg:flex-col">
        <div className="flex items-center gap-3 px-5 py-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-small.webp" alt="" width={155} height={112} className="h-10 w-auto" />
          <div className="min-w-0">
            <p className="truncate font-extrabold text-navy-900">HFS POS</p>
            <p className="text-xs text-muted">Administration</p>
          </div>
        </div>
        {canSell && (
          <div className="px-3 pb-2">
            <Link href="/pos" className="flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-red text-sm font-bold text-white shadow-md shadow-brand-red/25 hover:bg-brand-red-dark">
              <span aria-hidden className="text-lg leading-none">+</span> New sale
            </Link>
          </div>
        )}
        <div className="flex-1 overflow-y-auto pb-3">
          <AdminNav items={items} />
        </div>
        <div className="border-t border-line px-5 py-4 text-sm">
          <p className="font-semibold text-ink">{user.name}</p>
          <p className="text-xs text-muted">
            {ROLE_LABEL[user.role]}
            {user.branch ? ` · ${user.branch.name}` : ""}
          </p>
          <div className="mt-3 flex gap-4">
            <Link href="/account/password" className="font-semibold text-navy-900 hover:underline">Password</Link>
            <LogoutButton userId={user.id} className="font-semibold text-brand-red hover:underline" />
          </div>
        </div>
      </aside>
      <main className="tabbar-pad min-w-0 flex-1 px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-8 print:p-0">{children}</main>
    </div>
  );
}
