import { z } from "zod";
import { locationUrl } from "@/features/delivery/schema";

export const settingsSchema = z.object({
  storeName: z.string().trim().min(2).max(60).default("Hassan Fish Store"),
  storeNameUr: z.string().trim().max(60).default("حسن فش سٹور"),
  receiptHeader: z.string().trim().max(200).default(""),
  receiptFooter: z.string().trim().max(200).default("Thank you for shopping!"),
  /** Rounding of the payable total. */
  rounding: z.enum(["NONE", "NEAREST_1", "NEAREST_5", "NEAREST_10"]).default("NEAREST_1"),
  /** Highest bill discount (percent of subtotal) a cashier may give without a manager. */
  cashierMaxDiscountPercent: z.number().min(0).max(100).default(0),
  /** Optional tax shown on receipts; 0 = no tax line. */
  taxPercent: z.number().min(0).max(50).default(0),
  taxLabel: z.string().trim().max(20).default("GST"),
  defaultPaper: z.enum(["MM58", "MM80"]).default("MM58"),
  /** Shop pickup location printed on every delivery slip (riders come here). Empty = branch name + address. */
  pickupAddress: z.string().trim().max(300).default(""),
  /** Google Maps link of the shop; printed on delivery slips. Empty = the branch's own link (if any). */
  pickupLocationUrl: locationUrl.default(""),
  /** Stop a bill when it asks for more than the branch has in stock (items that were never stocked are not limited). */
  blockSaleBeyondStock: z.boolean().default(false),
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaultSettings = (): Settings => settingsSchema.parse({});
