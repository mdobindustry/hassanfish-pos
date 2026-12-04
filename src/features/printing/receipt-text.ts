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
  change: string;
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

export type Line = { text: string; bold?: boolean; big?: boolean; center?: boolean };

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
  L.push({ text: twoCol("Change", r.change, w) });
  L.push(rule);
  if (r.footer) for (const x of wrap(r.footer, w)) L.push({ text: x, center: true });
  return L;
}

/** ESC/POS bytes: init, lines (bold/centre), feed, optional partial cut. */
export function escpos(lines: Line[], opts: { cut?: boolean } = {}): Uint8Array {
  const ESC = 0x1b;
  const GS = 0x1d;
  const out: number[] = [ESC, 0x40]; // initialise
  for (const l of lines) {
    out.push(ESC, 0x61, l.center ? 1 : 0); // align
    out.push(ESC, 0x45, l.bold ? 1 : 0); // bold
    for (const ch of l.text.replace(/[^\x20-\x7E]/g, "")) out.push(ch.charCodeAt(0));
    out.push(0x0a);
  }
  out.push(ESC, 0x61, 0, ESC, 0x45, 0);
  out.push(ESC, 0x64, 4); // feed 4 lines so the text clears the tear bar
  if (opts.cut) out.push(GS, 0x56, 0x42, 0x00); // partial cut (ignored by printers without a cutter)
  return Uint8Array.from(out);
}
