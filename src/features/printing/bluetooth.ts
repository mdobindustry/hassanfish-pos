"use client";

/**
 * Printing to Bluetooth (BLE) ESC/POS thermal printers from Android Chrome / desktop Chrome via
 * Web Bluetooth. Not available on iPhone/iPad (Safari has no Web Bluetooth) or in Firefox.
 * Classic-Bluetooth-only printers (SPP, no BLE) cannot be reached from a browser either; for those
 * use the RawBT app or the browser print dialog (see docs/PRINTER_SETUP.md).
 */

type Characteristic = {
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValueWithoutResponse?: (v: BufferSource) => Promise<void>;
  writeValue: (v: BufferSource) => Promise<void>;
};
type Service = { getCharacteristics: () => Promise<Characteristic[]> };
type Gatt = { connected: boolean; connect: () => Promise<Gatt>; disconnect: () => void; getPrimaryServices: () => Promise<Service[]> };
type Device = { id: string; name?: string; gatt?: Gatt };
type Bluetooth = { requestDevice: (o: unknown) => Promise<Device>; getDevices?: () => Promise<Device[]> };

/** GATT services used by common cheap BLE receipt printers (Xprinter, GOOJPRT, MPT, Rongta, …). */
const SERVICES: (number | string)[] = [
  0x18f0,
  0xff00,
  0xffe0,
  0xae30,
  0xfee7,
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
];

/** kind: how this device prints directly. "dialog" (default) = system print dialog / any installed printer. */
export type PrinterPrefs = { width: 32 | 48; cut: boolean; name?: string; id?: string; kind?: "bluetooth" | "usb" | "dialog"; baud?: number };
const KEY = "hfs-pos:printer";

export function loadPrefs(): PrinterPrefs {
  try {
    return { width: 32, cut: false, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return { width: 32, cut: false };
  }
}
export function savePrefs(p: PrinterPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage blocked */
  }
}

export const bluetoothSupported = () => typeof navigator !== "undefined" && "bluetooth" in navigator;
const bt = () => (navigator as unknown as { bluetooth: Bluetooth }).bluetooth;

let device: Device | null = null;
let writer: Characteristic | null = null;

async function findWriter(d: Device): Promise<Characteristic> {
  const gatt = await d.gatt!.connect();
  for (const svc of await gatt.getPrimaryServices()) {
    for (const ch of await svc.getCharacteristics()) if (ch.properties.writeWithoutResponse || ch.properties.write) return ch;
  }
  throw new Error("This printer has no writable Bluetooth channel the browser can use.");
}

/** Opens the browser's device picker (must be called from a tap). */
export async function choosePrinter(): Promise<{ name: string }> {
  const d = await bt().requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
  writer = await findWriter(d);
  device = d;
  const prefs = loadPrefs();
  savePrefs({ ...prefs, kind: "bluetooth", name: d.name ?? "Bluetooth printer", id: d.id });
  return { name: d.name ?? "Bluetooth printer" };
}

/** Reconnects to the remembered printer without the picker where Chrome allows it. */
async function ensureConnected(): Promise<Characteristic> {
  if (device?.gatt?.connected && writer) return writer;
  if (!device) {
    const id = loadPrefs().id;
    const known = id && bt().getDevices ? (await bt().getDevices!()).find((x) => x.id === id) : undefined;
    if (!known) throw new Error("NO_PRINTER");
    device = known;
  }
  writer = await findWriter(device);
  return writer;
}

/** Sends bytes in small chunks (cheap printers have tiny buffers). Resolves when all were written. */
export async function printBytes(bytes: Uint8Array) {
  const ch = await ensureConnected();
  const CHUNK = 100;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const part = bytes.slice(i, i + CHUNK);
    if (ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse) await ch.writeValueWithoutResponse(part);
    else await ch.writeValue(part);
    await new Promise((r) => setTimeout(r, 25));
  }
}

export function forgetPrinter() {
  try {
    device?.gatt?.disconnect();
  } catch {
    /* already gone */
  }
  device = null;
  writer = null;
  const p = loadPrefs();
  savePrefs({ width: p.width, cut: p.cut, baud: p.baud });
}
