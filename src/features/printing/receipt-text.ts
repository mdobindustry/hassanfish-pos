/**
 * Plain-text receipt layout for thermal printers: 32 characters per line on 58 mm paper,
 * 48 on 80 mm. Shared by the ESC/POS (Bluetooth) printer path. Text is ASCII only: most cheap
 * printers have no Urdu font (Urdu would need raster printing, tested per printer model).
 */
export type ReceiptData = {
  storeName: string;
  branchName: string;
  branchAddress?: string | null;
  branchPhone?: string | null;
  header?: string;
  footer?: string;
  receiptNo: string;
  dateTime: string;
  cashier: string;
  voided?: boolean;
  items: { name: string; qty: string; unit: string; rate: string; amount: string }[];
  subtotal: string;
  discount?: string | null;
  tax?: { label: string; amount: string } | null;
  rounding?: string | null;
  total: string;
  payments: { label: string; amount: string }[];
  /** null: no change line (delivery orders). */
  change: string | null;
};

export type Width = 32 | 48;

/** Anything a basic printer cannot print (Urdu, smart quotes, dashes) becomes plain ASCII. */
export function ascii(s: string): string {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/×/g, "x")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function center(s: string, w: Width): string {
  const t = ascii(s).slice(0, w);
  return " ".repeat(Math.floor((w - t.length) / 2)) + t;
}

/** Left text and right-aligned value on one line; the left side is cut if both do not fit. */
export function twoCol(left: string, right: string, w: Width): string {
  const r = ascii(right);
  const indent = left.match(/^ */)![0];
  const l = (indent + ascii(left)).slice(0, Math.max(0, w - r.length - 1));
  return l + " ".repeat(Math.max(1, w - l.length - r.length)) + r;
}

/** Word-wraps text to the paper width (long words are split). */
export function wrap(s: string, w: Width): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of ascii(s).split(" ")) {
    let wd = word;
    while (wd.length > w) {
      if (line) {
        out.push(line);
        line = "";
      }
      out.push(wd.slice(0, w));
      wd = wd.slice(w);
    }
    if (!wd) continue;
    if ((line ? line.length + 1 : 0) + wd.length > w) {
      out.push(line);
      line = wd;
    } else line = line ? `${line} ${wd}` : wd;
  }
  if (line) out.push(line);
  return out;
}

export type Line = { text: string; bold?: boolean; big?: boolean; center?: boolean; qr?: string };

export function receiptLines(r: ReceiptData, w: Width): Line[] {
  const rule = { text: "-".repeat(w) };
  const L: Line[] = [];
  L.push({ text: ascii(r.storeName).toUpperCase(), bold: true, center: true });
  for (const t of [r.branchName, r.branchAddress, r.branchPhone ? `Ph: ${r.branchPhone}` : null, r.header]) if (t) for (const x of wrap(t, w)) L.push({ text: x, center: true });
  L.push(rule);
  L.push({ text: twoCol("Receipt", r.receiptNo, w) });
  L.push({ text: twoCol("Date", r.dateTime, w) });
  L.push({ text: twoCol("Cashier", r.cashier, w) });
  if (r.voided) L.push({ text: "*** VOIDED ***", bold: true, center: true });
  L.push(rule);
  for (const i of r.items) {
    for (const x of wrap(i.name, w)) L.push({ text: x });
    L.push({ text: twoCol(`  ${i.qty}${i.unit} x ${i.rate}`, i.amount, w) });
  }
  L.push(rule);
  L.push({ text: twoCol("Subtotal", r.subtotal, w) });
  if (r.discount) L.push({ text: twoCol("Discount", `-${r.discount}`, w) });
  if (r.tax) L.push({ text: twoCol(r.tax.label, r.tax.amount, w) });
  if (r.rounding) L.push({ text: twoCol("Rounding", r.rounding, w) });
  L.push({ text: twoCol("TOTAL Rs", r.total, w), bold: true });
  for (const p of r.payments) L.push({ text: twoCol(p.label, p.amount, w) });
  if (r.change !== null) L.push({ text: twoCol("Change", r.change, w) });
  L.push(rule);
  if (r.footer) for (const x of wrap(r.footer, w)) L.push({ text: x, center: true });
  return L;
}

/** Delivery slip handed to the rider (same paper widths as receipts). */
export type SlipData = {
  storeName: string;
  branchName: string;
  branchAddress?: string | null;
  branchPhone?: string | null;
  orderNo: string;
  dateTime: string;
  service: string;
  riderName?: string | null;
  riderPhone?: string | null;
  riderVehicle?: string | null;
  pickupAddress?: string | null;
  pickupLocationUrl?: string | null;
  customerName: string;
  customerPhone: string;
  receiverPhone?: string | null;
  address: string;
  locationUrl?: string | null;
  items: { name: string; qty: string; unit: string; amount: string }[];
  /** Product order amount (formatted, no "Rs"). */
  total: string;
  paymentStatus: "PAID" | "COLLECT" | "UNPAID";
  paymentMethod: string;
  /** Cash on delivery: rider collects order + fare. Otherwise the order is already paid (or settled later). */
  cod?: boolean;
  /** Delivery fare (formatted); "0" when none. */
  deliveryFare?: string;
  /** What the rider collects (formatted). */
  collect?: string;
  note?: string | null;
};

export type SlipPayRow = { l: string; r?: string; bold?: boolean; box?: boolean; center?: boolean };

/**
 * Payment part of the rider slip, shared by the thermal text and the on-screen/browser paper.
 * COD: order amount + fare = total to collect. Paid in advance: order (already paid) and the fare only.
 */
export function slipPayRows(s: SlipData): SlipPayRow[] {
  const cod = s.cod ?? s.paymentStatus === "COLLECT";
  const fare = s.deliveryFare ?? "0";
  const collect = s.collect ?? (cod ? s.total : fare);
  const statusText = s.paymentStatus === "PAID" ? (cod ? "PAID (cash received)" : "PAID") : cod ? "COD - UNPAID" : "UNPAID";
  if (cod) {
    return [
      { l: "Product total", r: s.total },
      { l: "Delivery fare", r: fare },
      { l: "TOTAL TO COLLECT Rs", r: collect, bold: true },
      { l: "Payment: Cash on Delivery" },
      { l: `Status: ${statusText}`, bold: true },
      { l: `COLLECT Rs ${collect}`, box: true, center: true, bold: true },
    ];
  }
  const rows: SlipPayRow[] = [
    { l: "Product total", r: s.total },
    { l: s.paymentStatus === "PAID" ? "(ALREADY PAID)" : "(to be settled later)", center: true, bold: true },
    { l: `Payment: ${s.paymentMethod}` },
    { l: `Status: ${statusText}`, bold: true },
    { l: "Delivery fare", r: fare },
  ];
  const zero = /^0(\.0+)?$/.test(collect.replace(/,/g, ""));
  rows.push(zero ? { l: "NOTHING TO COLLECT", box: true, center: true, bold: true } : { l: `COLLECT ONLY Rs ${collect}`, box: true, center: true, bold: true });
  if (!zero) rows.push({ l: "(delivery fare only)", center: true });
  return rows;
}

export function slipLines(s: SlipData, w: Width): Line[] {
  const rule = { text: "-".repeat(w) };
  const L: Line[] = [];
  L.push({ text: "DELIVERY SLIP", bold: true, center: true });
  L.push({ text: ascii(s.storeName).toUpperCase(), bold: true, center: true });
  for (const t of [s.branchName, s.branchAddress, s.branchPhone ? `Ph: ${s.branchPhone}` : null]) if (t) for (const x of wrap(t, w)) L.push({ text: x, center: true });
  L.push(rule);
  L.push({ text: twoCol("Order", s.orderNo, w), bold: true });
  L.push({ text: twoCol("Date", s.dateTime, w) });
  L.push({ text: twoCol("Service", s.service, w) });
  if (s.riderName || s.riderPhone || s.riderVehicle) {
    L.push(rule);
    L.push({ text: "RIDER", bold: true });
    if (s.riderName) L.push({ text: twoCol("Name", s.riderName, w) });
    if (s.riderPhone) L.push({ text: twoCol("Phone", s.riderPhone, w) });
    if (s.riderVehicle) L.push({ text: twoCol("Bike No", s.riderVehicle, w), bold: true });
  }
  if (s.pickupAddress || s.pickupLocationUrl) {
    L.push(rule);
    L.push({ text: "PICKUP FROM", bold: true });
    if (s.pickupAddress) for (const x of wrap(s.pickupAddress, w)) L.push({ text: x });
    if (s.pickupLocationUrl) for (const x of wrap(s.pickupLocationUrl, w)) L.push({ text: x });
  }
  L.push(rule);
  L.push({ text: "DELIVER TO", bold: true });
  if (s.customerName) for (const x of wrap(s.customerName, w)) L.push({ text: x, bold: true });
  L.push({ text: `Phone: ${s.customerPhone}`, bold: !s.customerName });
  if (s.receiverPhone) L.push({ text: `Receiver: ${s.receiverPhone}` });
  if (s.address) for (const x of wrap(s.address, w)) L.push({ text: x });
  if (s.locationUrl) {
    L.push({ text: "Location (scan):" });
    L.push({ text: "", qr: s.locationUrl, center: true });
    for (const x of wrap(s.locationUrl, w)) L.push({ text: x });
  }
  L.push(rule);
  for (const i of s.items) L.push({ text: twoCol(`${i.qty}${i.unit} ${i.name}`, i.amount, w) });
  L.push(rule);
  for (const p of slipPayRows(s)) {
    if (p.box) {
      L.push({ text: "=".repeat(w) });
      L.push({ text: p.l, bold: true, center: true });
      L.push({ text: "=".repeat(w) });
    } else L.push({ text: p.r !== undefined ? twoCol(p.l, p.r, w) : p.l, bold: p.bold, center: p.center });
  }
  if (s.note) for (const x of wrap(`Note: ${s.note}`, w)) L.push({ text: x });
  L.push(rule);
  return L;
}

/** ESC/POS QR code (GS ( k): model 2, module size 6, error correction M. */
function qrBytes(data: string): number[] {
  const GS = 0x1d;
  const bytes = Array.from(new TextEncoder().encode(data.slice(0, 600)));
  const len = bytes.length + 3;
  return [
    GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00, // model 2
    GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06, // size
    GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31, // error correction M
    GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30, ...bytes, // store
    GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30, // print
  ];
}

/** ESC/POS bytes: init, lines (bold/centre), feed, optional partial cut. */
export function escpos(lines: Line[], opts: { cut?: boolean } = {}): Uint8Array {
  const ESC = 0x1b;
  const GS = 0x1d;
  const out: number[] = [ESC, 0x40]; // initialise
  for (const l of lines) {
    out.push(ESC, 0x61, l.center ? 1 : 0); // align
    out.push(ESC, 0x45, l.bold ? 1 : 0); // bold
    if (l.qr) {
      out.push(...qrBytes(l.qr), 0x0a);
      continue;
    }
    for (const ch of l.text.replace(/[^\x20-\x7E]/g, "")) out.push(ch.charCodeAt(0));
    out.push(0x0a);
  }
  out.push(ESC, 0x61, 0, ESC, 0x45, 0);
  out.push(ESC, 0x64, 4); // feed 4 lines so the text clears the tear bar
  if (opts.cut) out.push(GS, 0x56, 0x42, 0x00); // partial cut (ignored by printers without a cutter)
  return Uint8Array.from(out);
}
