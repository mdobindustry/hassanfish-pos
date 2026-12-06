import { z } from "zod";
import { PAYMENT_METHODS } from "@/lib/payment-methods";
import { FARE_RE } from "./fare";

export const SERVICES = ["INDRIVE", "BYKEA", "YANGO", "OTHER"] as const;
export const SERVICE_LABEL: Record<(typeof SERVICES)[number], string> = { INDRIVE: "inDrive", BYKEA: "Bykea", YANGO: "Yango", OTHER: "Other" };

export const DELIVERY_STATUS = ["PENDING", "DISPATCHED", "DELIVERED", "CANCELLED"] as const;
export const STATUS_LABEL: Record<(typeof DELIVERY_STATUS)[number], string> = { PENDING: "Waiting for rider", DISPATCHED: "With rider", DELIVERED: "Delivered", CANCELLED: "Cancelled" };

export const PAY_STATUS = ["PAID", "COLLECT", "UNPAID"] as const;
export const PAY_STATUS_LABEL: Record<(typeof PAY_STATUS)[number], string> = { PAID: "Paid", COLLECT: "Cash on delivery", UNPAID: "Unpaid" };

export { METHOD_LABEL } from "@/lib/payment-methods";

const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9\s-]{6,19}$/, "Enter a phone number like 0300 1234567 or +92 300 1234567");

/** http(s) share link only (Google Maps, WhatsApp location, Waze, …). Never javascript:/data: URLs. */
export const locationUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => {
    if (!v) return true;
    try {
      const u = new URL(v);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch {
      return false;
    }
  }, "Paste a full link starting with https:// (e.g. from Google Maps → Share)");

export const customerSchema = z
  .object({
    /** Optional — many phone / WhatsApp orders have only a number. */
    customerName: z.string().trim().max(80, "Name is too long").default(""),
    customerPhone: phone,
    receiverPhone: z.union([z.literal(""), phone]).default(""),
    /** Optional — the rider can call the customer or use the map link. */
    address: z.string().trim().max(300, "Address is too long").default(""),
    locationUrl: locationUrl.default(""),
    service: z.enum(SERVICES),
    serviceOther: z.string().trim().max(40).default(""),
    riderName: z.string().trim().max(60).default(""),
    riderPhone: z.union([z.literal(""), phone]).default(""),
    riderVehicle: z.string().trim().max(20, "Bike number is too long").default(""),
    pickupAddress: z.string().trim().max(300).default(""),
    pickupLocationUrl: locationUrl.default(""),
    paymentMethod: z.enum(PAYMENT_METHODS),
    paymentStatus: z.enum(PAY_STATUS),
    deliveryFare: z.string().trim().regex(FARE_RE, "Enter the delivery fare in rupees (0 if there is none)").default("0"),
    note: z.string().trim().max(300).default(""),
  })
  .refine((c) => c.service !== "OTHER" || c.serviceOther.length > 0, { message: "Name the delivery service", path: ["serviceOther"] });
export type CustomerInput = z.input<typeof customerSchema>;

export const createDeliverySchema = z.object({
  idempotencyKey: z.string().uuid(),
  lines: z
    .array(z.object({ productId: z.string().min(1), variantId: z.string().nullable(), quantity: z.string().max(12), openPrice: z.string().max(14).nullable() }))
    .min(1, "Add at least one item.")
    .max(200),
  discount: z.object({ type: z.enum(["AMOUNT", "PERCENT"]), value: z.string().max(14) }).nullable(),
  expectedTotal: z.string().max(16).optional(),
  customer: customerSchema,
  /** Waiting order (from an order taker) that this delivery order settles. */
  ticketId: z.string().max(40).optional(),
});

/** Google Maps link for a lat/lng pair (used by "use my current location"). */
export const mapsLink = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;

/** A human-readable service name. */
export const serviceName = (service: string, other?: string | null) => (service === "OTHER" ? other || "Other" : SERVICE_LABEL[service as keyof typeof SERVICE_LABEL]);
