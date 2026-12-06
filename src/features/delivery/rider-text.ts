/** Text to paste into the inDrive / Bykea / Yango chat or WhatsApp when booking the rider. */
export function riderText(o: { orderNo: string; storeName: string; branchName: string; pickupLocationUrl: string | null; pickupAddress?: string | null; riderName?: string | null; riderPhone?: string | null; riderVehicle?: string | null; customerName: string; customerPhone: string; receiverPhone?: string | null; address: string; locationUrl?: string | null; total: string; paymentStatus: string; paymentMethodLabel?: string; cod?: boolean; fare?: string; collect?: string }) {
  const cod = o.cod ?? o.paymentStatus === "COLLECT";
  const fare = o.fare ?? "0";
  const collect = o.collect ?? (cod ? o.total : fare);
  const nothing = /^0(\.0+)?$/.test(collect.replace(/,/g, ""));
  const pay = cod
    ? `CASH ON DELIVERY — collect Rs ${collect} (order Rs ${o.total} + delivery fare Rs ${fare})`
    : `Order Rs ${o.total} ${o.paymentStatus === "PAID" ? `already PAID${o.paymentMethodLabel ? ` (${o.paymentMethodLabel})` : ""}` : "to be settled later"} — ${nothing ? "collect nothing" : `collect delivery fare only: Rs ${collect}`}`;
  return [
    `Order ${o.orderNo} — ${o.storeName}`,
    `PICKUP: ${o.branchName}${o.pickupAddress ? `, ${o.pickupAddress}` : ""}${o.pickupLocationUrl ? `\n${o.pickupLocationUrl}` : ""}`,
    `DROP: ${[o.customerName, o.address].filter(Boolean).join(", ") || "call the customer"}${o.locationUrl ? `\n${o.locationUrl}` : ""}`,
    `Phone: ${o.customerPhone}${o.receiverPhone ? ` / receiver ${o.receiverPhone}` : ""}`,
    ...(o.riderName || o.riderPhone || o.riderVehicle ? [`Rider: ${[o.riderName, o.riderPhone, o.riderVehicle && `Bike ${o.riderVehicle}`].filter(Boolean).join(" · ")}`] : []),
    pay,
  ].join("\n");
}
