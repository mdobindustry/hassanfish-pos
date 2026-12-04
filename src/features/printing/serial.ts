"use client";

/**
 * Direct printing to USB / serial ESC/POS thermal printers from desktop Chrome or Edge (Web Serial).
 * Works with printers that appear as a COM / serial port (USB-serial, many USB thermal printers with
 * the "virtual COM port" driver, RS-232). Printers installed only as a Windows "printer" (spooler
 * driver) are reached through the system print dialog instead — see docs/PRINTER_SETUP.md.
 */

type Port = {
  open: (o: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  writable: WritableStream<Uint8Array> | null;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
};
type Serial = { requestPort: (o?: unknown) => Promise<Port>; getPorts: () => Promise<Port[]> };

export const serialSupported = () => typeof navigator !== "undefined" && "serial" in navigator;
const serial = () => (navigator as unknown as { serial: Serial }).serial;

let port: Port | null = null;

const label = (p: Port) => {
  const i = p.getInfo?.() ?? {};
  return i.usbVendorId ? `USB printer ${i.usbVendorId.toString(16).padStart(4, "0")}:${(i.usbProductId ?? 0).toString(16).padStart(4, "0")}` : "Serial printer";
};

/** Opens the browser's port picker (must be called from a click). */
export async function chooseSerialPrinter(): Promise<{ name: string }> {
  port = await serial().requestPort();
  return { name: label(port) };
}

async function knownPort(): Promise<Port> {
  if (port) return port;
  const ports = await serial().getPorts();
  if (!ports.length) throw new Error("NO_PRINTER");
  port = ports[0];
  return port;
}

/** Writes the bytes to the printer: open → write → close, so other tabs/apps can use the port too. */
export async function printSerial(bytes: Uint8Array, baudRate = 9600) {
  const p = await knownPort();
  try {
    await p.open({ baudRate });
  } catch (e) {
    // already open (e.g. a previous print still closing) → write anyway
    if (!(e instanceof Error && /already open/i.test(e.message))) throw e;
  }
  const w = p.writable!.getWriter();
  try {
    const CHUNK = 512;
    for (let i = 0; i < bytes.length; i += CHUNK) await w.write(bytes.slice(i, i + CHUNK));
  } finally {
    w.releaseLock();
    await p.close().catch(() => {});
  }
}

export function forgetSerialPrinter() {
  port = null;
}
