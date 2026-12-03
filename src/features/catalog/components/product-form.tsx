"use client";

import { useState } from "react";
import { saveProductAction } from "@/features/catalog/actions";
import { isWeightUnit, UNIT_NAME, UNITS, type UnitKey } from "@/features/catalog/schema";
import { ActionForm } from "@/components/ui/action-form";
import { btn, Card, Field, inputClass } from "@/components/ui";

export type VariantRow = { id?: string; name: string; nameUr: string; price: string; barcode: string; isActive: boolean };
export type ProductValues = {
  id?: string;
  name: string;
  nameUr: string;
  code: string;
  categoryId: string;
  unit: UnitKey;
  unitLabel: string;
  price: string;
  allowDecimal: boolean;
  isFavorite: boolean;
  isActive: boolean;
  barcodes: string[];
  variants: VariantRow[];
};

export function ProductForm({ initial, categories }: { initial: ProductValues; categories: { id: string; name: string }[] }) {
  const [p, setP] = useState<ProductValues>(initial);
  const [barcodeText, setBarcodeText] = useState(initial.barcodes.join("\n"));
  const set = <K extends keyof ProductValues>(k: K, v: ProductValues[K]) => setP((x) => ({ ...x, [k]: v }));
  const setVar = (i: number, patch: Partial<VariantRow>) => setP((x) => ({ ...x, variants: x.variants.map((v, j) => (j === i ? { ...v, ...patch } : v)) }));
  const payload = JSON.stringify({ ...p, barcodes: barcodeText.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean) });

  return (
    <ActionForm action={saveProductAction}>
      {({ errors, pending }) => {
        const err = (k: string) => errors[k];
        const barcodeErr = errors.barcodes ?? Object.entries(errors).find(([k]) => k.startsWith("barcodes."))?.[1];
        return (
          <>
            <input type="hidden" name="product" value={payload} />
            <div className="grid gap-6 lg:grid-cols-3">
              <div className="space-y-6 lg:col-span-2">
                <Card title="Product">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Name (on receipts)" htmlFor="name" error={err("name")} required>
                      <input id="name" className={inputClass} value={p.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Rahu Fish" aria-invalid={!!err("name")} />
                    </Field>
                    <Field label="Urdu name" htmlFor="nameUr">
                      <input id="nameUr" className={inputClass} dir="rtl" lang="ur" value={p.nameUr} onChange={(e) => set("nameUr", e.target.value)} />
                    </Field>
                    <Field label="Product code" htmlFor="code" error={err("code")} required hint="Short code cashiers can type, e.g. RAHU or 101.">
                      <input id="code" className={`${inputClass} uppercase`} value={p.code} onChange={(e) => set("code", e.target.value.toUpperCase())} aria-invalid={!!err("code")} />
                    </Field>
                    <Field label="Category" htmlFor="categoryId" error={err("categoryId")}>
                      <select id="categoryId" className={inputClass} value={p.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
                        <option value="">— None —</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                </Card>

                <Card title="Price & unit" description="The price is per one unit: per kg for kg items. Leave the price empty only if it changes every day; the cashier then enters it at the till.">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label="Sold by" htmlFor="unit" required>
                      <select
                        id="unit"
                        className={inputClass}
                        value={p.unit}
                        onChange={(e) => {
                          const u = e.target.value as UnitKey;
                          setP((x) => ({ ...x, unit: u, allowDecimal: isWeightUnit(u) }));
                        }}
                      >
                        {UNITS.map((u) => (
                          <option key={u} value={u}>{UNIT_NAME[u]}</option>
                        ))}
                      </select>
                    </Field>
                    {p.unit === "CUSTOM" && (
                      <Field label="Unit name" htmlFor="unitLabel" error={err("unitLabel")} required>
                        <input id="unitLabel" className={inputClass} value={p.unitLabel} onChange={(e) => set("unitLabel", e.target.value)} placeholder="plate" />
                      </Field>
                    )}
                    <Field label={`Price (Rs) per ${p.unit === "CUSTOM" ? p.unitLabel || "unit" : UNIT_NAME[p.unit].split(" ")[0].toLowerCase()}`} htmlFor="price" error={err("price")}>
                      <input id="price" className={inputClass} inputMode="decimal" value={p.price} onChange={(e) => set("price", e.target.value)} placeholder="e.g. 800" aria-invalid={!!err("price")} />
                    </Field>
                  </div>
                  <label className="mt-4 flex items-start gap-3 text-sm">
                    <input type="checkbox" className="mt-0.5 size-4 accent-brand-red" checked={p.allowDecimal} onChange={(e) => set("allowDecimal", e.target.checked)} />
                    <span>
                      <span className="font-semibold">Quantity can have decimals</span>
                      <span className="block text-muted">For weighed items, e.g. 1.75 kg. Leave off for pieces and packets.</span>
                    </span>
                  </label>
                </Card>

                <Card title="Variants (optional)" description="For one product sold in different forms with their own price, e.g. Whole / Cleaned, or Pack of 6 / Pack of 12. Empty price = the product price.">
                  {Object.entries(errors).filter(([k]) => k.startsWith("variants.")).slice(0, 1).map(([k, v]) => <p key={k} className="mb-2 text-sm font-semibold text-brand-red">{v}</p>)}
                  <ul className="space-y-2">
                    {p.variants.map((v, i) => (
                      <li key={v.id ?? `n${i}`} className={`grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[1.3fr_1fr_110px_1fr_auto] ${v.isActive ? "" : "opacity-50"}`}>
                        <input aria-label="Variant name" className={inputClass} value={v.name} placeholder="Name, e.g. Cleaned" onChange={(e) => setVar(i, { name: e.target.value })} />
                        <input aria-label="Variant Urdu name" className={inputClass} dir="rtl" value={v.nameUr} placeholder="اردو" onChange={(e) => setVar(i, { nameUr: e.target.value })} />
                        <input aria-label="Variant price" className={inputClass} inputMode="decimal" value={v.price} placeholder="Price" onChange={(e) => setVar(i, { price: e.target.value })} />
                        <input aria-label="Variant barcode" className={inputClass} value={v.barcode} placeholder="Barcode (optional)" onChange={(e) => setVar(i, { barcode: e.target.value.trim() })} />
                        <button type="button" className={btn("outline", "px-3")} onClick={() => (v.id ? setVar(i, { isActive: !v.isActive }) : setP((x) => ({ ...x, variants: x.variants.filter((_, j) => j !== i) })))}>
                          {v.id ? (v.isActive ? "Hide" : "Show") : "Remove"}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button type="button" className={btn("outline", "mt-3")} onClick={() => set("variants", [...p.variants, { name: "", nameUr: "", price: "", barcode: "", isActive: true }])}>
                    + Add variant
                  </button>
                </Card>
              </div>

              <div className="space-y-6">
                <Card title="Barcodes" description="One per line. Scan into this box with a USB scanner. Each barcode can belong to only one product.">
                  <textarea aria-label="Barcodes" className={`${inputClass} font-mono`} rows={4} value={barcodeText} onChange={(e) => setBarcodeText(e.target.value)} aria-invalid={!!barcodeErr} />
                  {barcodeErr && <p className="mt-1 text-xs font-semibold text-brand-red">{barcodeErr}</p>}
                </Card>
                <Card title="At the till">
                  <label className="flex items-center gap-3 text-sm font-semibold">
                    <input type="checkbox" className="size-4 accent-brand-red" checked={p.isActive} onChange={(e) => set("isActive", e.target.checked)} /> Available for sale
                  </label>
                  <label className="mt-3 flex items-center gap-3 text-sm font-semibold">
                    <input type="checkbox" className="size-4 accent-brand-red" checked={p.isFavorite} onChange={(e) => set("isFavorite", e.target.checked)} /> Favourite (shown first)
                  </label>
                </Card>
                <button type="submit" disabled={pending} className={btn("primary", "w-full")}>
                  {pending ? "Saving…" : "Save product"}
                </button>
              </div>
            </div>
          </>
        );
      }}
    </ActionForm>
  );
}
