import { z } from "zod";

export const UNITS = ["KG", "GRAM", "PIECE", "PACKET", "BOX", "DOZEN", "CUSTOM"] as const;
export type UnitKey = (typeof UNITS)[number];
export const UNIT_LABEL: Record<UnitKey, string> = { KG: "kg", GRAM: "g", PIECE: "pc", PACKET: "pkt", BOX: "box", DOZEN: "doz", CUSTOM: "" };
export const UNIT_NAME: Record<UnitKey, string> = { KG: "Kilogram (kg)", GRAM: "Gram (g)", PIECE: "Piece", PACKET: "Packet", BOX: "Box", DOZEN: "Dozen", CUSTOM: "Custom unit" };

/** Units sold by weight default to decimal quantities. */
export const isWeightUnit = (u: UnitKey) => u === "KG" || u === "GRAM";

const priceField = z
  .string()
  .trim()
  .refine((v) => v === "" || (/^\d{1,9}(\.\d{1,2})?$/.test(v) && Number(v) >= 0), "Enter a price like 800 or 799.50")
  .transform((v) => (v === "" ? null : v));

export const barcodeField = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9\-.]{3,48}$/, "Barcodes: 3–48 letters/digits");

export const variantSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Variant name").max(60),
  nameUr: z.string().trim().max(60).default(""),
  price: priceField,
  barcode: z.union([z.literal(""), barcodeField]).default(""),
  isActive: z.boolean().default(true),
});

export const productSchema = z
  .object({
    id: z.string().optional(),
    name: z.string().trim().min(2, "Enter the product name").max(80),
    nameUr: z.string().trim().max(80).default(""),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{1,20}$/, "1–20 letters/digits, e.g. RAHU or 101"),
    categoryId: z.string().default(""),
    unit: z.enum(UNITS),
    unitLabel: z.string().trim().max(12).default(""),
    price: priceField,
    allowDecimal: z.boolean(),
    isFavorite: z.boolean(),
    isActive: z.boolean(),
    barcodes: z.array(barcodeField).max(20),
    variants: z.array(variantSchema).max(30),
  })
  .refine((p) => p.unit !== "CUSTOM" || p.unitLabel.length > 0, { message: "Name the custom unit, e.g. plate", path: ["unitLabel"] });

export type ProductInput = z.infer<typeof productSchema>;
