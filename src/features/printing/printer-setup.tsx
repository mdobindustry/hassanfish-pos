"use client";

import { useEffect, useState } from "react";
import { bluetoothSupported, choosePrinter, forgetPrinter, loadPrefs, printBytes, savePrefs, type PrinterPrefs } from "./bluetooth";
import { escpos, receiptLines, type ReceiptData } from "./receipt-text";

const sample = (store: string, branch: string): ReceiptData => ({
  storeName: store,
  branchName: branch,
  footer: "Printer test - no sale",
  receiptNo: "TEST",
  dateTime: new Date().toLocaleString("en-PK", { timeZone: "Asia/Karachi" }),
  cashier: "Test",
  items: [
    { name: "Rahu Fish", qty: "1.75", unit: "kg", rate: "800", amount: "1,400" },
    { name: "A product with a long name to check the line wrapping", qty: "2", unit: "pkt", rate: "450", amount: "900" },
  ],
  subtotal: "2,300",
  total: "2,300",
  payments: [{ label: "Cash", amount: "3,000" }],
  change: "700",
});

export function PrinterSetup({ store, branch }: { store: string; branch: string }) {
  const [prefs, setPrefs] = useState<PrinterPrefs>({ width: 32, cut: false });
  const [supported, setSupported] = useState<boolean | null>(null);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // Saved printer and browser capabilities are only available on the device.
    /* eslint-disable react-hooks/set-state-in-effect */
    setPrefs(loadPrefs());
    setSupported(bluetoothSupported());
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  const update = (p: Partial<PrinterPrefs>) => {
    const next = { ...prefs, ...p };
    setPrefs(next);
    savePrefs(next);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setMsg({ text: m === "NO_PRINTER" ? "Connect a printer first." : /cancel/i.test(m) ? "No printer chosen." : `Failed: ${m}`, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-line bg-white p-5">
        <h2 className="font-bold text-navy-900">Paper</h2>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {([32, 48] as const).map((w) => (
            <button key={w} type="button" aria-pressed={prefs.width === w} onClick={() => update({ width: w })} className="h-12 rounded-xl border border-line font-semibold aria-pressed:border-navy-900 aria-pressed:bg-navy-900 aria-pressed:text-white">
              {w === 32 ? "58 mm (mini)" : "80 mm"}
            </button>
          ))}
        </div>
        <label className="mt-3 flex items-center gap-3 text-sm">
          <input type="checkbox" className="size-4 accent-brand-red" checked={prefs.cut} onChange={(e) => update({ cut: e.target.checked })} /> Cut paper after each receipt (printers with a cutter)
        </label>
      </section>

      <section className="rounded-2xl border border-line bg-white p-5">
        <h2 className="font-bold text-navy-900">Bluetooth printer (Android Chrome)</h2>
        {supported === false ? (
          <p className="mt-2 text-sm text-muted">
            This browser cannot talk to Bluetooth printers (iPhone/iPad Safari and Firefox cannot). Use the <strong>Print</strong> button on the receipt instead (system print dialog), or on Android use the RawBT app — see the printer guide.
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-muted">
              Printer: <strong className="text-ink">{prefs.name ?? "not connected"}</strong>. Switch the printer on, then tap Connect and choose it from the list. Works with Bluetooth Low Energy (BLE) ESC/POS printers.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <button type="button" disabled={busy} onClick={() => run(async () => setMsg({ text: `Connected: ${(await choosePrinter()).name}` }))} className="h-12 rounded-xl bg-navy-900 font-bold text-white disabled:opacity-50">
                {prefs.name ? "Change printer" : "Connect"}
              </button>
              <button
                type="button"
                disabled={busy || !prefs.name}
                onClick={() =>
                  run(async () => {
                    await printBytes(escpos(receiptLines(sample(store, branch), prefs.width), { cut: prefs.cut }));
                    setMsg({ text: "Test sent. A short receipt should come out; check that every line fits the paper." });
                  })
                }
                className="h-12 rounded-xl bg-brand-red font-bold text-white disabled:opacity-50"
              >
                Print test
              </button>
              <button
                type="button"
                disabled={busy || !prefs.name}
                onClick={() => {
                  forgetPrinter();
                  setPrefs(loadPrefs());
                  setMsg({ text: "Printer removed from this device." });
                }}
                className="h-12 rounded-xl border border-line font-semibold disabled:opacity-50"
              >
                Forget
              </button>
            </div>
          </>
        )}
        {msg && <p role={msg.error ? "alert" : "status"} className={`mt-3 text-sm ${msg.error ? "font-semibold text-brand-red" : "text-emerald-800"}`}>{msg.text}</p>}
      </section>
    </div>
  );
}
