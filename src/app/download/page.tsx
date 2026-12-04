import type { Metadata } from "next";
import Link from "next/link";
import { APP_BUILDS, GITHUB_MIRROR, RELEASE_NOTES, type AppBuild } from "@/lib/app-release";
import { getCurrentUser } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Download App" };

const mb = (n: number) => (n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const day = (s: string) => new Date(`${s}T12:00:00+05:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const STEPS: Record<AppBuild["platform"], string[]> = {
  android: [
    "Tap Download on the phone or tablet (or send the file to it by WhatsApp / USB).",
    "Open the downloaded file. If Android asks, allow installing from this source, then tap Install.",
    "Open HFS POS and sign in with your usual username and password.",
    "In the till, tap Printer once to connect the Bluetooth receipt printer.",
  ],
  windows: [
    "Download and run HFS-POS-Setup. If Windows SmartScreen shows “Windows protected your PC”, click More info → Run anyway (the installer is not code-signed yet).",
    "Tick “Print bills without the print dialog” only on a counter PC whose default printer is the receipt printer.",
    "Open HFS POS from the desktop or Start menu and sign in.",
    "In the till, open Printer to choose USB, Bluetooth or the system printer.",
  ],
};

export default async function DownloadPage() {
  const user = await getCurrentUser();
  return (
    <main className="min-h-dvh bg-offwhite">
      <header className="bg-navy-950 text-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-4">
          <Link href={user ? "/" : "/login"} className="flex items-center gap-3">
            <span className="rounded-xl bg-white px-2 py-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-small.webp" alt="Hassan Fish Store" width={155} height={112} className="h-8 w-auto" />
            </span>
            <span className="font-bold">HFS POS</span>
          </Link>
          <Link href={user ? "/" : "/login"} className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20">
            {user ? "Back to POS" : "Sign in on the web"}
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-4xl px-4 py-8">
        <h1 className="text-3xl font-bold text-navy-900">Download the HFS POS app</h1>
        <p className="mt-2 max-w-2xl text-muted">
          The app is the same POS as <strong className="text-ink">pos.hassanfishstore.com</strong>: same logins, same sales, stock, delivery orders and reports. Whatever is done in the app shows on the web at once, and the other way round. An internet connection is needed to sign in.
        </p>

        <div className="mt-6 grid gap-4 md:grid-cols-2 [&>*]:min-w-0">
          {APP_BUILDS.map((b) => (
            <section key={b.platform} className="flex flex-col rounded-2xl border border-line bg-white p-5" aria-labelledby={`${b.platform}-h`} data-testid={`app-${b.platform}`}>
              <h2 id={`${b.platform}-h`} className="text-lg font-bold text-navy-900">{b.title}</h2>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted">Version</dt>
                <dd className="font-semibold" data-testid="version">{b.version}{b.versionCode ? ` (build ${b.versionCode})` : ""}</dd>
                <dt className="text-muted">Released</dt>
                <dd>{day(b.released)}</dd>
                <dt className="text-muted">Size</dt>
                <dd>{mb(b.size)}</dd>
                <dt className="text-muted">Needs</dt>
                <dd>{b.requires}</dd>
              </dl>
              <a href={b.file} download className="mt-4 inline-flex h-12 items-center justify-center rounded-xl bg-brand-red px-5 font-bold text-white shadow-sm hover:bg-brand-red-dark" data-testid={`download-${b.platform}`}>
                Download for {b.platform === "android" ? "Android" : "Windows"}
              </a>
              <ol className="mt-4 list-decimal space-y-1 ps-5 text-sm text-ink">
                {STEPS[b.platform].map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <p className="mt-3 text-xs break-all text-muted">SHA-256: {b.sha256}</p>
            </section>
          ))}
        </div>

        <section className="mt-6 rounded-2xl border border-line bg-white p-5" aria-labelledby="other-h">
          <h2 id="other-h" className="font-bold text-navy-900">iPhone, iPad and Mac</h2>
          <p className="mt-1 text-sm text-muted">
            Open pos.hassanfishstore.com in Safari, tap Share → <strong className="text-ink">Add to Home Screen</strong>. On a Mac, open it in Chrome or Edge and choose <strong className="text-ink">Install HFS POS</strong> from the address bar.
          </p>
        </section>

        <section className="mt-6 rounded-2xl border border-line bg-white p-5" aria-labelledby="updates-h">
          <h2 id="updates-h" className="font-bold text-navy-900">Updates</h2>
          <p className="mt-1 text-sm text-muted">
            New POS features reach the app automatically: it always opens the latest version of the POS, so there is usually nothing to reinstall. A new download is only needed when this page shows a higher version number.
          </p>
          <ul className="mt-3 space-y-3">
            {RELEASE_NOTES.map((r) => (
              <li key={r.version}>
                <p className="text-sm font-semibold text-navy-900">Version {r.version} · {day(r.date)}</p>
                <ul className="mt-1 list-disc space-y-0.5 ps-5 text-sm">
                  {r.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">
            The same files are also on <a href={GITHUB_MIRROR} className="underline" rel="noopener noreferrer" target="_blank">GitHub</a> (check the SHA-256 above).
          </p>
        </section>
      </div>
    </main>
  );
}
