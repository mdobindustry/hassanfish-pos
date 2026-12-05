import type { Metadata } from "next";
import Link from "next/link";
import { requireTill } from "@/lib/auth/guard";
import { getSettings } from "@/features/settings/queries";
import { PrinterSetup } from "@/features/printing/printer-setup";
import { TillHeader } from "@/components/layout/till-header";

export const metadata: Metadata = { title: "Printer setup" };

export default async function PrinterPage() {
  const user = await requireTill();
  const settings = await getSettings();
  return (
    <div className="tabbar-pad min-h-dvh lg:pb-0">
      <TillHeader user={user} current="printer" />
      <main className="mx-auto max-w-lg px-4 py-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h1 className="text-xl font-bold text-navy-900 sm:text-2xl">Printer setup</h1>
          <Link href="/pos" className="hidden rounded-lg bg-navy-900 px-4 py-2 text-sm font-semibold text-white lg:inline-block">Back to till</Link>
        </div>
        <p className="mb-4 text-sm text-muted">Settings are saved on this device only. Each phone or computer is set up once.</p>
        <PrinterSetup store={settings.storeName} branch={user.branch.name} />
      </main>
    </div>
  );
}
