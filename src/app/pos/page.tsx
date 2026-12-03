import type { Metadata } from "next";
import Link from "next/link";
import { requireTill } from "@/lib/auth/guard";
import { logoutAction } from "@/features/auth/actions";
import { ROLE_LABEL } from "@/lib/permissions";

export const metadata: Metadata = { title: "Till" };

export default async function PosPage() {
  const user = await requireTill();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-3 bg-navy-950 px-4 py-2.5 text-white">
        <div className="flex items-center gap-3">
          <span className="rounded-lg bg-white px-2 py-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.webp" alt="Hassan Fish Store" width={332} height={240} className="h-7 w-auto" />
          </span>
          <div className="leading-tight">
            <p className="text-sm font-bold">{user.branch.name}</p>
            <p className="text-xs text-white/60">{user.name} · {ROLE_LABEL[user.role]}</p>
          </div>
        </div>
        <nav className="flex items-center gap-2 text-sm">
          {user.branchIds.length > 1 && <Link href="/branch" className="rounded-lg px-3 py-1.5 hover:bg-white/10">Switch branch</Link>}
          {user.role !== "CASHIER" && <Link href="/admin" className="rounded-lg px-3 py-1.5 hover:bg-white/10">Admin</Link>}
          <form action={logoutAction}>
            <button className="rounded-lg bg-white/10 px-3 py-1.5 font-semibold hover:bg-white/20">Sign out</button>
          </form>
        </nav>
      </header>
      <main className="grid flex-1 place-items-center p-6">
        <div className="max-w-md rounded-2xl border border-line bg-white p-6 text-center shadow-[var(--shadow-card)]">
          <p className="text-lg font-bold text-navy-900">Billing screen arrives in Phase 2</p>
          <p className="mt-2 text-sm text-muted">Sign-in, branches and staff accounts are ready. Products, cart, payments and receipts are the next milestone.</p>
        </div>
      </main>
    </div>
  );
}
