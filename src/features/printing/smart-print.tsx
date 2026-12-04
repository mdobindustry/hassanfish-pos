"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { bluetoothSupported, loadPrefs, printBytes } from "./bluetooth";

type Doc = { node: ReactNode; mm: 58 | 80 };

/**
 * Prints a bill or slip from inside the app (no page change, also offline):
 *  - a Bluetooth printer set up on this device → straight to it (ESC/POS);
 *  - otherwise, or on "Choose printer…" → the system print dialog, where the user picks any installed printer.
 */
export function useSmartPrint() {
  const [doc, setDoc] = useState<Doc | null>(null);
  const print = useCallback(async (opts: { node: (mm: 58 | 80) => ReactNode; bytes: (width: 32 | 48, cut: boolean) => Uint8Array; dialog?: boolean }): Promise<{ via: "bluetooth" | "dialog"; error?: string }> => {
    const prefs = loadPrefs();
    let error: string | undefined;
    if (!opts.dialog && bluetoothSupported() && prefs.name) {
      try {
        await printBytes(opts.bytes(prefs.width, prefs.cut));
        return { via: "bluetooth" };
      } catch (e) {
        error = `Bluetooth printer not reachable (${e instanceof Error ? e.message : "error"}). Opening the print dialog instead.`;
      }
    }
    const mm = prefs.width === 48 ? 80 : 58;
    setDoc({ node: opts.node(mm), mm });
    return { via: "dialog", error };
  }, []);
  const sheet = doc ? <PrintSheet doc={doc} onDone={() => setDoc(null)} /> : null;
  return { print, sheet };
}

function PrintSheet({ doc, onDone }: { doc: Doc; onDone: () => void }) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  // onDone changes every render; keep the latest without re-running the print effect (one dialog per print).
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  });
  useEffect(() => {
    const el = document.createElement("div");
    el.className = "hfs-print-root";
    document.body.appendChild(el);
    // The portal target only exists after this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoot(el);
    return () => el.remove();
  }, []);
  useEffect(() => {
    if (!root) return;
    const style = document.createElement("style");
    style.textContent = `@media print { @page { size: ${doc.mm}mm auto; margin: 0; } }`;
    document.head.appendChild(style);
    document.body.classList.add("hfs-printing");
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      document.body.classList.remove("hfs-printing");
      style.remove();
      doneRef.current();
    };
    window.addEventListener("afterprint", done, { once: true });
    // Wait (briefly) for QR codes to render, then open the print dialog.
    const start = Date.now();
    let t: ReturnType<typeof setTimeout>;
    const go = () => {
      if (root.querySelector("[data-qr-pending]") && Date.now() - start < 1500) {
        t = setTimeout(go, 50);
        return;
      }
      window.print();
      t = setTimeout(done, 500); // browsers without afterprint
    };
    t = setTimeout(go, 50);
    return () => {
      clearTimeout(t);
      window.removeEventListener("afterprint", done);
    };
  }, [root, doc]);
  return root ? createPortal(doc.node, root) : null;
}

/** "Print" + "Choose printer…" buttons with the result message. */
export function PrintButtons({
  label,
  node,
  bytes,
  onPrinted,
  autoPrint = false,
  className = "",
}: {
  label: string;
  node: (mm: 58 | 80) => ReactNode;
  bytes: (w: 32 | 48, cut: boolean) => Uint8Array;
  onPrinted?: () => void;
  /** Print once as soon as this appears (the cashier already chose "Print bill" / "Confirm & print slip"). */
  autoPrint?: boolean;
  className?: string;
}) {
  const { print, sheet } = useSmartPrint();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [btName, setBtName] = useState<string | null>(null);
  useEffect(() => {
    // Printer prefs live on the device.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBtName(bluetoothSupported() ? (loadPrefs().name ?? null) : null);
  }, []);
  const autoDone = useRef(false);
  const run = async (dialog: boolean) => {
    setBusy(true);
    setMsg(null);
    const r = await print({ node, bytes, dialog });
    setBusy(false);
    setMsg(r.error ? { text: r.error, error: true } : r.via === "bluetooth" ? { text: `Sent to ${loadPrefs().name ?? "the printer"}.` } : null);
    onPrinted?.();
  };
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    if (!autoPrint || autoDone.current) return;
    autoDone.current = true;
    void runRef.current(false);
  }, [autoPrint]);
  return (
    <div className={className}>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <button type="button" disabled={busy} onClick={() => run(false)} className="h-12 rounded-xl bg-navy-900 px-4 font-bold text-white disabled:opacity-50">
          {busy ? "Printing…" : btName ? `${label} (${btName})` : label}
        </button>
        <button type="button" disabled={busy} onClick={() => run(true)} title="Open the print dialog and choose a printer" className="h-12 rounded-xl border border-line px-3 text-sm font-semibold text-navy-900 hover:bg-navy-100 disabled:opacity-50">
          Choose printer…
        </button>
      </div>
      {msg && <p role={msg.error ? "alert" : "status"} className={`mt-1 text-center text-xs ${msg.error ? "font-semibold text-brand-red" : "text-muted"}`}>{msg.text}</p>}
      {sheet}
    </div>
  );
}
