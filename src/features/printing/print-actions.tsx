"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { bluetoothSupported, loadPrefs, printBytes } from "./bluetooth";
import { escpos, receiptLines, type ReceiptData } from "./receipt-text";

/** Buttons under a receipt: the browser print dialog (any printer with a driver) and, where possible, a Bluetooth thermal printer. */
export function PrintActions({ receipt }: { receipt: ReceiptData }) {
  const [bt, setBt] = useState<{ supported: boolean; name?: string }>({ supported: false });
  const [state, setState] = useState<{ busy: boolean; msg?: string; error?: boolean }>({ busy: false });
  useEffect(() => {
    // Browser capabilities are only known on the device.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBt({ supported: bluetoothSupported(), name: loadPrefs().name });
  }, []);
  const printBt = async () => {
    setState({ busy: true });
    try {
      const prefs = loadPrefs();
      await printBytes(escpos(receiptLines(receipt, prefs.width), { cut: prefs.cut }));
      // Web Bluetooth confirms delivery to the printer, not that paper came out.
      setState({ busy: false, msg: "Sent to the printer." });
    } catch (e) {
      const m = e instanceof Error && e.message === "NO_PRINTER" ? "Connect the printer first (Printer setup)." : `Printing failed: ${e instanceof Error ? e.message : "unknown error"}. Check that the printer is on and nearby, then try again.`;
      setState({ busy: false, msg: m, error: true });
    }
  };
  return (
    <div className="mx-auto mt-4 max-w-md space-y-2 print:hidden">
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" onClick={() => window.print()} className="h-12 rounded-xl bg-navy-900 font-bold text-white">
          Print
        </button>
        {bt.supported && (
          <button type="button" disabled={state.busy} onClick={printBt} className="h-12 rounded-xl border border-navy-900 font-bold text-navy-900 disabled:opacity-50">
            {state.busy ? "Printing…" : bt.name ? `Print to ${bt.name}` : "Print to Bluetooth printer"}
          </button>
        )}
      </div>
      {state.msg && <p role={state.error ? "alert" : "status"} className={`text-center text-sm ${state.error ? "font-semibold text-brand-red" : "text-muted"}`}>{state.msg}</p>}
      <p className="text-center text-xs text-muted">
        <Link href="/pos/printer" className="font-semibold underline">Printer setup &amp; test</Link>
        {!bt.supported && " · Bluetooth printing needs Chrome on Android or a computer (not iPhone)."}
      </p>
    </div>
  );
}
