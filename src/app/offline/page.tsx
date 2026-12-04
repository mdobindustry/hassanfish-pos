import type { Metadata } from "next";

export const metadata: Metadata = { title: "Offline" };
export const dynamic = "force-static";

/** Generic page shown by the service worker when a page other than the till is opened without internet. Contains no user data. */
export default function OfflinePage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-navy-950 px-6 text-center text-white">
      <div className="max-w-sm">
        <p className="text-2xl font-bold">No internet connection</p>
        <p className="mt-2 text-white/75">The till still works offline: sales are kept on this device and sent automatically when the connection is back. Admin pages need internet.</p>
        <a href="/pos" className="mt-6 inline-flex h-12 items-center rounded-xl bg-brand-red px-6 font-bold text-white">
          Open the till
        </a>
      </div>
    </main>
  );
}
