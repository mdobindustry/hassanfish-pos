"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { LogoutButton } from "@/components/pwa/logout-button";
import { NavIcon, type NavItem } from "@/components/layout/admin-nav";

const OPEN_EVENT = "hfs:open-menu";

export type MobileTab = { href: string; label: string; icon: string; match?: string[] };
export type MobileUser = { id: string; name: string; roleLabel: string; branchName?: string | null };

/** Best (longest) matching href for the current path; "/admin" and "/pos" only match exactly. */
function useActive(hrefs: string[]) {
  const pathname = usePathname();
  const exact = new Set(["/admin", "/pos"]);
  const best = hrefs
    .filter((h) => (exact.has(h) ? pathname === h : pathname === h || pathname.startsWith(`${h}/`)))
    .sort((a, b) => b.length - a.length)[0];
  return { pathname, best };
}

/** Button that opens the mobile menu drawer (for headers rendered outside <MobileNav>). */
export function MenuButton({ className = "", label = "Menu" }: { className?: string; label?: string }) {
  return (
    <button type="button" aria-label="Open menu" aria-haspopup="dialog" onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))} className={className}>
      <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden>
        <path d="M4 7h16M4 12h16M4 17h16" />
      </svg>
      <span className="sr-only">{label}</span>
    </button>
  );
}

/**
 * Phone/tablet navigation (hidden from 1024px up, where the sidebar / full header is used):
 * - optional light top bar with the menu button, page title and a quick action
 * - slide-in drawer with every menu item grouped, the signed-in user, password and sign-out
 * - fixed bottom tab bar with the most used screens and "More" (opens the drawer)
 */
export function MobileNav({
  items,
  tabs,
  user,
  topBar,
  quick,
  extra,
}: {
  items: NavItem[];
  tabs: MobileTab[];
  user: MobileUser;
  topBar?: { subtitle: string };
  quick?: { href: string; label: string };
  extra?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const { pathname, best } = useActive(items.map((i) => i.href));
  const tabActive = useActive(tabs.flatMap((t) => [t.href, ...(t.match ?? [])]));
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    panel.current?.querySelector<HTMLElement>("a[aria-current=page], a")?.focus();
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const title = items.find((i) => i.href === best)?.label ?? "HFS POS";
  const isTab = (t: MobileTab) => tabActive.best !== undefined && [t.href, ...(t.match ?? [])].includes(tabActive.best);
  const moreActive = !tabs.some(isTab);

  return (
    <>
      {topBar && (
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-white/95 px-2 backdrop-blur print:hidden lg:hidden" style={{ paddingTop: "env(safe-area-inset-top)" }}>
          <MenuButton className="grid size-11 place-items-center rounded-xl text-navy-900 active:bg-navy-100" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-small.webp" alt="" width={155} height={112} className="h-8 w-auto" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate font-bold text-navy-900">{title}</p>
            <p className="truncate text-[11px] text-muted">{topBar.subtitle}</p>
          </div>
          {quick && pathname !== quick.href && (
            <Link href={quick.href} className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl bg-brand-red px-3 text-sm font-bold text-white shadow-sm shadow-brand-red/30 active:bg-brand-red-dark">
              <span aria-hidden className="text-lg leading-none">+</span>
              {quick.label}
            </Link>
          )}
        </header>
      )}

      {/* Bottom tab bar */}
      <nav aria-label="Quick navigation" className="hfs-tabbar pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/97 shadow-[0_-6px_20px_-12px_rgb(0_0_0/0.3)] backdrop-blur print:hidden lg:hidden">
        <ul className="mx-auto grid max-w-2xl" style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}>
          {tabs.map((t) => {
            const active = isTab(t);
            return (
              <li key={t.href}>
                <Link
                  href={t.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex h-16 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${active ? "text-brand-red" : "text-navy-900/70 active:text-navy-900"}`}
                >
                  <span className={`grid h-7 w-12 place-items-center rounded-full transition ${active ? "bg-brand-red/10" : ""}`}>
                    <NavIcon name={t.icon} size={21} />
                  </span>
                  <span className="max-w-full truncate px-1">{t.label}</span>
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={open}
              className={`flex h-16 w-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${moreActive ? "text-brand-red" : "text-navy-900/70"}`}
            >
              <span className={`grid h-7 w-12 place-items-center rounded-full ${moreActive ? "bg-brand-red/10" : ""}`}>
                <svg viewBox="0 0 24 24" width={21} height={21} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
                  <path d="M4 7h16M4 12h16M4 17h10" />
                </svg>
              </span>
              More
            </button>
          </li>
        </ul>
      </nav>

      {/* Drawer */}
      {open && (
      <div className="fixed inset-0 z-50 lg:hidden">
        <div onClick={close} className="hfs-fade-in absolute inset-0 bg-navy-950/50" />
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          className="hfs-slide-in absolute inset-y-0 start-0 flex w-[86%] max-w-sm flex-col bg-white shadow-2xl"
          style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <div className="flex items-center gap-3 bg-navy-950 px-4 py-4 text-white">
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white/15 text-lg font-bold">{user.name.slice(0, 1).toUpperCase()}</span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate font-bold">{user.name}</p>
              <p className="truncate text-xs text-white/70">
                {user.roleLabel}
                {user.branchName ? ` · ${user.branchName}` : ""}
              </p>
            </div>
            <button type="button" onClick={close} aria-label="Close menu" className="grid size-10 place-items-center rounded-full text-2xl leading-none hover:bg-white/10">
              ×
            </button>
          </div>
          <nav aria-label="Menu" className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
            <ul>
              {items.map((n, i) => {
                const active = n.href === best;
                const heading = n.group && n.group !== items[i - 1]?.group ? n.group : null;
                return (
                  <li key={n.href}>
                    {heading && <p className="px-3 pt-4 pb-1 text-[11px] font-bold tracking-wider text-muted uppercase">{heading}</p>}
                    <Link
                      href={n.href}
                      onClick={close}
                      aria-current={active ? "page" : undefined}
                      className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-[15px] font-semibold ${active ? "bg-brand-red text-white" : "text-navy-900 active:bg-navy-100"}`}
                    >
                      <NavIcon name={n.icon} size={20} />
                      {n.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
            {extra && <div className="mt-3 border-t border-line px-1 pt-3">{extra}</div>}
          </nav>
          <div className="grid grid-cols-2 gap-2 border-t border-line p-3">
            <Link href="/account/password" onClick={close} className="grid h-11 place-items-center rounded-xl border border-line text-sm font-semibold text-navy-900">
              Change password
            </Link>
            <LogoutButton userId={user.id} className="h-11 w-full rounded-xl bg-brand-red/10 text-sm font-bold text-brand-red" />
          </div>
        </div>
      </div>
      )}
    </>
  );
}
