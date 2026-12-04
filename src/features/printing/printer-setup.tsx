"use client";

import { useEffect, useState } from "react";
import {
  bluetoothSupported,
  choosePrinter,
  forgetPrinter,
  loadPrefs,
  printBytes,
  savePrefs,
  type PrinterPrefs,
} from "./bluetooth";
import {
  chooseSerialPrinter,
  forgetSerialPrinter,
  printSerial,
  serialSupported,
} from "./serial";
import { escpos, receiptLines, type ReceiptData } from "./receipt-text";
import { ReceiptPaper } from "./papers";
import { useSmartPrint } from "./smart-print";

type Kind = "bluetooth" | "usb" | "dialog";
const KINDS: { key: Kind; title: string; text: string }[] = [
  {
    key: "bluetooth",
    title: "Bluetooth printer",
    text: "Android phone/tablet (Chrome) + BLE thermal printer. Prints directly.",
  },
  {
    key: "usb",
    title: "USB / serial printer",
    text: "Windows/Mac/Linux PC (Chrome or Edge) + thermal printer on a COM/serial port. Prints directly.",
  },
  {
    key: "dialog",
    title: "System printer",
    text: "Any printer installed on this computer/phone (driver, AirPrint, RawBT). Uses the print window.",
  },
];

const sample = (store: string, branch: string): ReceiptData => ({
  storeName: store,
  branchName: branch,
  footer: "Printer test - no sale",
  receiptNo: "TEST",
  dateTime: new Date().toLocaleString("en-PK", { timeZone: "Asia/Karachi" }),
  cashier: "Test",
  items: [
    {
      name: "Rahu Fish",
      qty: "1.75",
      unit: "kg",
      rate: "800",
      amount: "1,400",
    },
    {
      name: "A product with a long name to check the line wrapping",
      qty: "2",
      unit: "pkt",
      rate: "450",
      amount: "900",
    },
  ],
  subtotal: "2,300",
  total: "2,300",
  payments: [{ label: "Cash", amount: "3,000" }],
  change: "700",
});

export function PrinterSetup({
  store,
  branch,
}: {
  store: string;
  branch: string;
}) {
  const [prefs, setPrefs] = useState<PrinterPrefs>({ width: 32, cut: false });
  const [supported, setSupported] = useState<boolean | null>(null);
  const [serialOk, setSerialOk] = useState<boolean | null>(null);
  const { print, sheet } = useSmartPrint();
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // Saved printer and browser capabilities are only available on the device.
    /* eslint-disable react-hooks/set-state-in-effect */
    setPrefs(loadPrefs());
    setSupported(bluetoothSupported());
    setSerialOk(serialSupported());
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
      setMsg({
        text:
          m === "NO_PRINTER"
            ? "Connect a printer first."
            : /cancel|no port selected/i.test(m)
              ? "No printer chosen."
              : `Failed: ${m}`,
        error: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const kind: Kind = prefs.kind ?? (prefs.name ? "bluetooth" : "dialog");
  const test = () =>
    escpos(receiptLines(sample(store, branch), prefs.width), {
      cut: prefs.cut,
    });
  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-line bg-white p-5">
        <h2 className="font-bold text-navy-900">How does this device print?</h2>
        <div
          className="mt-3 grid gap-2 sm:grid-cols-3"
          role="radiogroup"
          aria-label="Printer connection"
        >
          {KINDS.map((k) => (
            <button
              key={k.key}
              type="button"
              role="radio"
              aria-checked={kind === k.key}
              onClick={() => {
                if (k.key !== kind) {
                  if (kind === "bluetooth") forgetPrinter();
                  if (kind === "usb") forgetSerialPrinter();
                  const p = loadPrefs();
                  const next = {
                    width: p.width,
                    cut: p.cut,
                    baud: p.baud,
                    kind: k.key,
                  };
                  savePrefs(next);
                  setPrefs(next);
                  setMsg(null);
                }
              }}
              className="rounded-xl border border-line p-3 text-left aria-checked:border-navy-900 aria-checked:bg-navy-900 aria-checked:text-white"
            >
              <span className="block font-bold">{k.title}</span>
              <span className="mt-0.5 block text-xs opacity-80">{k.text}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-white p-5">
        <h2 className="font-bold text-navy-900">Paper</h2>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {([32, 48] as const).map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={prefs.width === w}
              onClick={() => update({ width: w })}
              className="h-12 rounded-xl border border-line font-semibold aria-pressed:border-navy-900 aria-pressed:bg-navy-900 aria-pressed:text-white"
            >
              {w === 32 ? "58 mm (mini)" : "80 mm"}
            </button>
          ))}
        </div>
        <label className="mt-3 flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-brand-red"
            checked={prefs.cut}
            onChange={(e) => update({ cut: e.target.checked })}
          />{" "}
          Cut paper after each receipt (printers with a cutter)
        </label>
      </section>

      {kind === "bluetooth" && (
        <section className="rounded-2xl border border-line bg-white p-5">
          <h2 className="font-bold text-navy-900">
            Bluetooth printer (Android Chrome)
          </h2>
          {supported === false ? (
            <p className="mt-2 text-sm text-muted">
              This browser cannot talk to Bluetooth printers (iPhone/iPad Safari
              and Firefox cannot). Use the <strong>Print</strong> button on the
              receipt instead (system print dialog), or on Android use the RawBT
              app — see the printer guide.
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm text-muted">
                Printer:{" "}
                <strong className="text-ink">
                  {prefs.name ?? "not connected"}
                </strong>
                . Switch the printer on, then tap Connect and choose it from the
                list. Works with Bluetooth Low Energy (BLE) ESC/POS printers.
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const r = await choosePrinter();
                      setPrefs(loadPrefs());
                      setMsg({ text: `Connected: ${r.name}` });
                    })
                  }
                  className="h-12 rounded-xl bg-navy-900 font-bold text-white disabled:opacity-50"
                >
                  {prefs.name ? "Change printer" : "Connect"}
                </button>
                <button
                  type="button"
                  disabled={busy || !prefs.name}
                  onClick={() =>
                    run(async () => {
                      await printBytes(
                        escpos(
                          receiptLines(sample(store, branch), prefs.width),
                          { cut: prefs.cut },
                        ),
                      );
                      setMsg({
                        text: "Test sent. A short receipt should come out; check that every line fits the paper.",
                      });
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
        </section>
      )}

      {kind === "usb" && (
        <section className="rounded-2xl border border-line bg-white p-5">
          <h2 className="font-bold text-navy-900">
            USB / serial printer (Chrome or Edge on a computer)
          </h2>
          {serialOk === false ? (
            <p className="mt-2 text-sm text-muted">
              This browser cannot open USB/serial ports. Use Chrome or Edge on a
              computer, or choose “System printer”.
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm text-muted">
                Printer:{" "}
                <strong className="text-ink">
                  {prefs.name ?? "not connected"}
                </strong>
                . Plug in and switch on the printer, tap Connect and choose its
                port (often “USB Serial” or a COM port). If the list is empty,
                the printer is installed as a Windows printer — use “System
                printer” instead.
              </p>
              <label className="mt-3 block text-sm font-semibold">
                Speed (baud rate)
                <select
                  value={prefs.baud ?? 9600}
                  onChange={(e) => update({ baud: Number(e.target.value) })}
                  className="mt-1 block h-11 w-full rounded-lg border border-line px-2 sm:w-60"
                >
                  {[9600, 19200, 38400, 57600, 115200].map((b) => (
                    <option key={b} value={b}>
                      {b}
                      {b === 9600 ? " (most printers)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const r = await chooseSerialPrinter();
                      update({ kind: "usb", name: r.name });
                      setMsg({ text: `Connected: ${r.name}` });
                    })
                  }
                  className="h-12 rounded-xl bg-navy-900 font-bold text-white disabled:opacity-50"
                >
                  {prefs.name ? "Change printer" : "Connect"}
                </button>
                <button
                  type="button"
                  disabled={busy || !prefs.name}
                  onClick={() =>
                    run(async () => {
                      await printSerial(test(), prefs.baud ?? 9600);
                      setMsg({
                        text: "Test sent. If nothing or garbled text comes out, try another speed.",
                      });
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
                    forgetSerialPrinter();
                    const p = loadPrefs();
                    const next = {
                      width: p.width,
                      cut: p.cut,
                      baud: p.baud,
                      kind: "usb" as const,
                    };
                    savePrefs(next);
                    setPrefs(next);
                    setMsg({ text: "Printer removed from this device." });
                  }}
                  className="h-12 rounded-xl border border-line font-semibold disabled:opacity-50"
                >
                  Forget
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {kind === "dialog" && (
        <section className="rounded-2xl border border-line bg-white p-5">
          <h2 className="font-bold text-navy-900">System printer</h2>
          <p className="mt-1 text-sm text-muted">
            Bills print as a {prefs.width === 48 ? "80" : "58"} mm receipt
            through the print window (no PDF). In the printer&apos;s settings
            set the paper to {prefs.width === 48 ? "80" : "58"} mm and margins
            to none once.
          </p>
          <p className="mt-2 rounded-lg bg-navy-100 px-3 py-2 text-sm text-navy-900">
            <strong>Print without the window (PC):</strong> set the receipt
            printer as the default printer and start Chrome/Edge with{" "}
            <code className="rounded bg-white px-1">--kiosk-printing</code> (see
            the printer guide). Every Print then goes straight to the printer.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void print({
                node: (mm) => (
                  <ReceiptPaper data={sample(store, branch)} mm={mm} />
                ),
                bytes: test,
                dialog: true,
              })
            }
            className="mt-3 h-12 w-full rounded-xl bg-brand-red font-bold text-white disabled:opacity-50 sm:w-60"
          >
            Print test
          </button>
        </section>
      )}

      <section className="rounded-2xl border border-line bg-white p-5">
        <h2 className="font-bold text-navy-900">Preview</h2>
        <p className="mt-1 text-sm text-muted">
          How a receipt looks on {prefs.width === 48 ? "80" : "58"} mm paper.
        </p>
        <div className="mt-3 overflow-x-auto rounded-lg bg-offwhite p-3">
          <div className="mx-auto w-fit bg-white shadow">
            <ReceiptPaper
              data={sample(store, branch)}
              mm={prefs.width === 48 ? 80 : 58}
            />
          </div>
        </div>
      </section>
      {msg && (
        <p
          role={msg.error ? "alert" : "status"}
          className={`text-sm ${msg.error ? "font-semibold text-brand-red" : "text-emerald-800"}`}
        >
          {msg.text}
        </p>
      )}
      {sheet}
    </div>
  );
}
