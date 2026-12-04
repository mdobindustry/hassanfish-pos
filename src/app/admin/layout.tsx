import Link from "next/link";
import { requirePermission } from "@/lib/auth/guard";
import { can, ROLE_LABEL, type Permission } from "@/lib/permissions";
import { LogoutButton } from "@/components/pwa/logout-button";
import { AdminNav, type NavItem } from "@/components/layout/admin-nav";

const NAV: (NavItem & { permission: Permission })[] = [
  { href: "/admin", label: "Overview", icon: "overview", permission: "admin.view" },
  { href: "/pos", label: "POS Billing", icon: "pos", permission: "pos.sell", group: "Selling" },
  { href: "/admin/sales", label: "Sales", icon: "receipt", permission: "sales.view", group: "Selling" },
  { href: "/admin/deliveries", label: "Delivery orders", icon: "branches", permission: "delivery.view", group: "Selling" },
  { href: "/admin/products", label: "Products", icon: "products", permission: "product.manage", group: "Catalogue" },
  { href: "/admin/categories", label: "Categories", icon: "categories", permission: "category.manage", group: "Catalogue" },
  { href: "/admin/prices", label: "Branch prices", icon: "content", permission: "branchPrice.edit", group: "Catalogue" },
  { href: "/admin/reports", label: "Reports & analytics", icon: "overview", permission: "reports.view", group: "Reports" },
  { href: "/admin/stock", label: "Branch stock", icon: "products", permission: "stock.view", group: "Stock" },
  { href: "/admin/stock/assign", label: "Assign stock", icon: "content", permission: "stock.transfer", group: "Stock" },
  { href: "/admin/stock/history", label: "Stock history", icon: "audit", permission: "stock.view", group: "Stock" },
  { href: "/admin/branches", label: "Branches", icon: "branches", permission: "branch.manage", group: "Business" },
  { href: "/admin/users", label: "Users & cashiers", icon: "users", permission: "user.manage", group: "Business" },
  { href: "/admin/settings", label: "Settings", icon: "settings", permission: "settings.manage", group: "System" },
  { href: "/admin/audit", label: "Audit log", icon: "audit", permission: "audit.view", group: "System" },
  { href: "/admin/data", label: "Data & backup", icon: "settings", permission: "data.manage", group: "System" },
  { href: "/download", label: "Download App", icon: "content", permission: "admin.view", group: "System" },
];

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const user = await requirePermission("admin.view");
  const items = NAV.filter((n) => can(user, n.permission)).map(({ href, label, icon, group }) => ({ href, label, icon, group }));
  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <aside className="border-b border-line bg-white print:hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-60 lg:shrink-0 lg:flex-col lg:border-e lg:border-b-0">
        <div className="flex items-center gap-3 px-5 py-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-small.webp" alt="" width={155} height={112} className="h-10 w-auto" />
          <div className="min-w-0">
            <p className="truncate font-extrabold text-navy-900">HFS POS</p>
            <p className="text-xs text-muted">Administration</p>
          </div>
        </div>
        <div className="lg:flex-1 lg:overflow-y-auto">
          <AdminNav items={items} />
        </div>
        <div className="hidden border-t border-line px-5 py-4 text-sm lg:block">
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
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 print:p-0">{children}</main>
    </div>
  );
}
