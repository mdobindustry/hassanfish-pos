/** Text to paste into the inDrive / Bykea / Yango chat or WhatsApp when booking the rider. */
export function riderText(o: { orderNo: string; storeName: string; branchName: string; pickupLocationUrl: string | null; customerName: string; customerPhone: string; receiverPhone?: string | null; address: string; locationUrl?: string | null; total: string; paymentStatus: string }) {
  const pay = o.paymentStatus === "COLLECT" ? `Collect from customer: Rs ${o.total}` : o.paymentStatus === "PAID" ? "Already paid — collect nothing" : `Unpaid (Rs ${o.total})`;
  return [
    `Order ${o.orderNo} — ${o.storeName}`,
    `PICKUP: ${o.branchName}${o.pickupLocationUrl ? `\n${o.pickupLocationUrl}` : ""}`,
    `DROP: ${o.customerName}, ${o.address}${o.locationUrl ? `\n${o.locationUrl}` : ""}`,
    `Phone: ${o.customerPhone}${o.receiverPhone ? ` / receiver ${o.receiverPhone}` : ""}`,
    pay,
  ].join("\n");
}
