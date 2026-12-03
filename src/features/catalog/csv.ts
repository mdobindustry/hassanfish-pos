import { z } from "zod";
import { barcodeField, UNITS } from "./schema";

export const CSV_HEADER = ["code", "name", "name_ur", "category", "unit", "unit_label", "price", "decimal_qty", "favourite", "active", "barcodes"] as const;
/** Optional column: Urdu category name, used when a missing category is created during import. */
export const CSV_OPTIONAL = ["category_ur"] as const;

const yes = (v: string) => /^(1|y|yes|true)$/i.test(v.trim());

export const csvRowSchema = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,20}$/, "code: 1–20 letters/digits"),
    name: z.string().trim().min(2, "name required").max(80),
    name_ur: z.string().trim().max(80),
    category: z.string().trim().max(40),
    unit: z.string().trim().toUpperCase().pipe(z.enum(UNITS, { message: `unit must be one of ${UNITS.join(", ")}` })),
    unit_label: z.string().trim().max(12),
    price: z
      .string()
      .trim()
      .refine((v) => v === "" || /^\d{1,9}(\.\d{1,2})?$/.test(v), "price must be like 800 or 799.50"),
    decimal_qty: z.string().transform(yes),
    favourite: z.string().transform(yes),
    active: z.string().transform((v) => v.trim() === "" || yes(v)),
    barcodes: z
      .string()
      .transform((v) => v.split("|").map((s) => s.trim()).filter(Boolean))
      .pipe(z.array(barcodeField).max(20)),
  })
  .refine((r) => r.unit !== "CUSTOM" || r.unit_label.length > 0, { message: "unit_label required for CUSTOM", path: ["unit_label"] });

export type CsvRow = z.infer<typeof csvRowSchema>;
