"use client";

import { useEffect, useState } from "react";
import { slipPayRows, type ReceiptData, type SlipData } from "./receipt-text";

const paper = (mm: 58 | 80) => ({ width: `${mm}mm`, padding: "2mm 2.5mm", fontFamily: "ui-monospace, Menlo, Consolas, monospace", fontSize: mm === 58 ? "11px" : "12px", lineHeight: 1.35, color: "#000", background: "#fff" });
const Row = ({ l, r, bold }: { l: string; r: string; bold?: boolean }) => (
  <div style={{ display: "flex", justifyContent: "space-between", gap: 6, fontWeight: bold ? 700 : 400 }}>
    <span>{l}</span>
    <span style={{ whiteSpace: "nowrap" }}>{r}</span>
  </div>
);
const Rule = () => <div style={{ borderTop: "1px dashed #000", margin: "4px 0" }} />;

/** Customer bill on thermal paper (browser print). Mirrors the ESC/POS layout. */
export function ReceiptPaper({ data: r, mm }: { data: ReceiptData; mm: 58 | 80 }) {
  return (
    <div style={paper(mm)}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontWeight: 700, fontSize: "1.15em", textTransform: "uppercase" }}>{r.storeName}</div>
        <div>{r.branchName}</div>
        {r.branchAddress && <div>{r.branchAddress}</div>}
        {r.branchPhone && <div>Ph: {r.branchPhone}</div>}
        {r.header && <div>{r.header}</div>}
      </div>
      <Rule />
      <Row l="Receipt" r={r.receiptNo} />
      <Row l="Date" r={r.dateTime} />
      <Row l="Cashier" r={r.cashier} />
      {r.voided && <div style={{ textAlign: "center", fontWeight: 700 }}>*** VOIDED ***</div>}
      <Rule />
      {r.items.map((i, k) => (
        <div key={k} style={{ marginBottom: 2 }}>
          <div>{i.name}</div>
          <Row l={`  ${i.qty}${i.unit} x ${i.rate}`} r={i.amount} />
        </div>
      ))}
      <Rule />
      <Row l="Subtotal" r={r.subtotal} />
      {r.discount && <Row l="Discount" r={`-${r.discount}`} />}
      {r.tax && <Row l={r.tax.label} r={r.tax.amount} />}
      {r.rounding && <Row l="Rounding" r={r.rounding} />}
      <Row l="TOTAL Rs" r={r.total} bold />
      {r.payments.map((p, k) => (
        <Row key={k} l={p.label} r={p.amount} />
      ))}
      {r.change !== null && <Row l="Change" r={r.change} />}
      <Rule />
      {r.footer && <div style={{ textAlign: "center" }}>{r.footer}</div>}
    </div>
  );
}

/** QR code of a link as an <img> (data URL; no network). */
export function QrImage({ text, size = 120 }: { text: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    import("qrcode").then((q) => q.toDataURL(text, { margin: 1, width: size * 2, errorCorrectionLevel: "M" })).then((u) => live && setSrc(u)).catch(() => {});
    return () => {
      live = false;
    };
  }, [text, size]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} width={size} height={size} alt="QR code of the location link" data-qr-ready="1" style={{ display: "block", margin: "4px auto" }} /> : <div data-qr-pending="1" style={{ width: size, height: size, margin: "4px auto" }} />;
}


/** Rider slip: shop, customer, phones, address, location (link + QR), items, amount and payment status. */
export function SlipPaper({ data: s, mm }: { data: SlipData; mm: 58 | 80 }) {
  return (
    <div style={paper(mm)}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontWeight: 700, letterSpacing: 1 }}>DELIVERY SLIP</div>
        <div style={{ fontWeight: 700, fontSize: "1.1em", textTransform: "uppercase" }}>{s.storeName}</div>
        <div>{s.branchName}</div>
        {s.branchAddress && <div>{s.branchAddress}</div>}
        {s.branchPhone && <div>Ph: {s.branchPhone}</div>}
      </div>
      <Rule />
      <Row l="Order" r={s.orderNo} bold />
      <Row l="Date" r={s.dateTime} />
      <Row l="Service" r={s.service} />
      {(s.riderName || s.riderPhone || s.riderVehicle) && (
        <>
          <Rule />
          <div style={{ fontWeight: 700 }}>RIDER</div>
          {s.riderName && <Row l="Name" r={s.riderName} />}
          {s.riderPhone && <Row l="Phone" r={s.riderPhone} />}
          {s.riderVehicle && <Row l="Bike No" r={s.riderVehicle} bold />}
        </>
      )}
      {(s.pickupAddress || s.pickupLocationUrl) && (
        <>
          <Rule />
          <div style={{ fontWeight: 700 }}>PICKUP FROM</div>
          {s.pickupAddress && <div>{s.pickupAddress}</div>}
          {s.pickupLocationUrl && (
            <div style={{ wordBreak: "break-all" }}>
              <a href={s.pickupLocationUrl} style={{ color: "#000" }}>
                {s.pickupLocationUrl}
              </a>
            </div>
          )}
        </>
      )}
      <Rule />
      <div style={{ fontWeight: 700 }}>DELIVER TO</div>
      {s.customerName && <div style={{ fontWeight: 700, fontSize: "1.1em" }}>{s.customerName}</div>}
      <div style={{ fontWeight: s.customerName ? undefined : 700 }}>Phone: {s.customerPhone}</div>
      {s.receiverPhone && <div>Receiver: {s.receiverPhone}</div>}
      {s.address && <div style={{ marginTop: 2 }}>{s.address}</div>}
      {s.locationUrl && (
        <>
          <QrImage text={s.locationUrl} />
          <div style={{ wordBreak: "break-all", textAlign: "center" }}>
            <a href={s.locationUrl} style={{ color: "#000" }}>
              {s.locationUrl}
            </a>
          </div>
        </>
      )}
      <Rule />
      {s.items.map((i, k) => (
        <Row key={k} l={`${i.qty}${i.unit} ${i.name}`} r={i.amount} />
      ))}
      <Rule />
      {slipPayRows(s).map((p, k) =>
        p.box ? (
          <div key={k} style={{ textAlign: "center", fontWeight: 700, fontSize: "1.15em", border: "2px solid #000", padding: "3px 2px", marginTop: 4 }}>
            {p.l}
          </div>
        ) : p.r !== undefined ? (
          <Row key={k} l={p.l} r={p.r} bold={p.bold} />
        ) : (
          <div key={k} style={{ textAlign: p.center ? "center" : undefined, fontWeight: p.bold ? 700 : undefined }}>
            {p.l}
          </div>
        ),
      )}
      {s.note && <div style={{ marginTop: 4 }}>Note: {s.note}</div>}
      <Rule />
    </div>
  );
}
