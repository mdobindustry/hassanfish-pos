import type { ReactNode } from "react";

/** Centered card used by login, branch choice and password screens. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-[radial-gradient(60rem_30rem_at_50%_-10%,var(--color-navy-700),transparent),linear-gradient(var(--color-navy-950),var(--color-navy-900))] px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center text-white">
          <span className="rounded-2xl bg-white px-4 py-2 shadow-lg">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-small.webp" alt="Hassan Fish Store" width={155} height={112} className="h-14 w-auto" />
          </span>
          <p className="mt-3 text-xs font-bold tracking-[0.2em] text-gold uppercase">Point of Sale</p>
        </div>
        <section className="rounded-2xl bg-white p-6 shadow-2xl sm:p-7">
          <h1 className="text-xl font-bold text-navy-900">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </section>
      </div>
    </main>
  );
}
