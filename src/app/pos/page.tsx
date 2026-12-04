import type { Metadata } from "next";
import Link from "next/link";
import { requireTill } from "@/lib/auth/guard";
import { LogoutButton } from "@/components/pwa/logout-button";
import { can, ROLE_LABEL } from "@/lib/permissions";
import { getTillCatalog } from "@/features/billing/catalog";
import { getSettings } from "@/features/settings/queries";
import { Till } from "@/features/billing/components/till";
import { InstallApp } from "@/components/pwa/install-app";

export const metadata: Metadata = { title: "Till" };

export default async function PosPage() {
  const user = await requireTill();
  const [{ items, categories }, settings] = await Promise.all([getTillCatalog(user.branch.id), getSettings()]);
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex shrink-0 items-center justify-between gap-3 bg-navy-950 px-3 py-2 text-white">
        <div className="flex min-w-0 items-center gap-3">
          <span className="rounded-lg bg-white px-2 py-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-small.webp" alt="Hassan Fish Store" width={155} height={112} className="h-7 w-auto" />
          </span>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-bold">{user.branch.name}</p>
            <p className="truncate text-xs text-white/60">{user.name} · {ROLE_LABEL[user.role]}</p>
          </div>
        </div>
        <nav className="flex shrink-0 items-center gap-1 text-sm">
          <InstallApp />
          <Link href="/sales" className="rounded-lg px-2.5 py-1.5 hover:bg-white/10">Bills</Link>
          <Link href="/pos/printer" className="hidden rounded-lg px-2.5 py-1.5 hover:bg-white/10 sm:block">Printer</Link>
          {user.branchIds.length > 1 && <Link href="/branch" className="hidden rounded-lg px-2.5 py-1.5 hover:bg-white/10 sm:block">Branch</Link>}
          {user.role !== "CASHIER" && <Link href="/admin" className="rounded-lg px-2.5 py-1.5 hover:bg-white/10">Admin</Link>}
          <LogoutButton userId={user.id} className="rounded-lg bg-white/10 px-2.5 py-1.5 font-semibold hover:bg-white/20" />
        </nav>
      </header>
      <Till
        items={items}
        categories={categories}
        userId={user.id}
        branchId={user.branch.id}
        storageKey={`hfs-pos:bill:${user.id}:${user.branch.id}`}
        settings={{ taxPercent: settings.taxPercent, taxLabel: settings.taxLabel, rounding: settings.rounding, cashierMaxDiscountPercent: settings.cashierMaxDiscountPercent }}
        perms={{ canApplyDiscount: can(user, "discount.apply"), canOverrideDiscount: can(user, "discount.override") }}
      />
    </div>
  );
}
