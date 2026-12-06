"use client";

import { saveSettingsAction } from "@/features/settings/actions";
import type { Settings } from "@/features/settings/schema";
import { ActionForm } from "@/components/ui/action-form";
import { btn, Card, Field, Input, Select, Textarea } from "@/components/ui";

export function SettingsForm({ values }: { values: Settings }) {
  return (
    <ActionForm action={saveSettingsAction}>
      {({ errors, pending }) => (
        <>
          <Card title="Store & receipt">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Store name (English)" htmlFor="storeName" error={errors.storeName} required>
                <Input id="storeName" name="storeName" defaultValue={values.storeName} />
              </Field>
              <Field label="Store name (Urdu)" htmlFor="storeNameUr" error={errors.storeNameUr}>
                <Input id="storeNameUr" name="storeNameUr" defaultValue={values.storeNameUr} dir="rtl" lang="ur" />
              </Field>
              <Field label="Receipt header line" htmlFor="receiptHeader" error={errors.receiptHeader} hint="Optional, e.g. NTN or a short slogan.">
                <Textarea id="receiptHeader" name="receiptHeader" rows={2} defaultValue={values.receiptHeader} />
              </Field>
              <Field label="Receipt footer" htmlFor="receiptFooter" error={errors.receiptFooter}>
                <Textarea id="receiptFooter" name="receiptFooter" rows={2} defaultValue={values.receiptFooter} />
              </Field>
              <Field label="Default paper width" htmlFor="defaultPaper">
                <Select id="defaultPaper" name="defaultPaper" defaultValue={values.defaultPaper}>
                  <option value="MM58">58 mm (mini printer)</option>
                  <option value="MM80">80 mm</option>
                </Select>
              </Field>
            </div>
          </Card>
          <Card title="Delivery pickup location">
            <p className="mb-3 text-sm text-muted">Printed automatically on every delivery slip so the rider knows where to collect the order.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Shop pickup address" htmlFor="pickupAddress" error={errors.pickupAddress} hint="Empty = branch name and address.">
                <Textarea id="pickupAddress" name="pickupAddress" rows={2} defaultValue={values.pickupAddress} placeholder="Hassan Fish Store, shop no., market, area" />
              </Field>
              <Field label="Shop Google Maps link" htmlFor="pickupLocationUrl" error={errors.pickupLocationUrl} hint="Google Maps → Share → Copy link. Empty = the branch's own link.">
                <Input id="pickupLocationUrl" name="pickupLocationUrl" type="url" inputMode="url" defaultValue={values.pickupLocationUrl} placeholder="https://maps.app.goo.gl/…" />
              </Field>
            </div>
          </Card>
          <Card title="Totals & discounts">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Round the payable total" htmlFor="rounding" hint="Applied once to the grand total; the difference is printed on the receipt.">
                <Select id="rounding" name="rounding" defaultValue={values.rounding}>
                  <option value="NONE">No rounding (paisa)</option>
                  <option value="NEAREST_1">To the nearest Rs 1</option>
                  <option value="NEAREST_5">To the nearest Rs 5</option>
                  <option value="NEAREST_10">To the nearest Rs 10</option>
                </Select>
              </Field>
              <Field label="Cashier discount limit (% of bill)" htmlFor="cashierMaxDiscountPercent" error={errors.cashierMaxDiscountPercent} hint="0 = cashiers cannot give discounts; managers always can.">
                <Input id="cashierMaxDiscountPercent" name="cashierMaxDiscountPercent" type="number" min={0} max={100} step="0.5" defaultValue={values.cashierMaxDiscountPercent} />
              </Field>
              <Field label="Tax (%)" htmlFor="taxPercent" error={errors.taxPercent} hint="0 = no tax line on receipts. Ask your accountant before enabling.">
                <Input id="taxPercent" name="taxPercent" type="number" min={0} max={50} step="0.01" defaultValue={values.taxPercent} />
              </Field>
              <Field label="Tax label" htmlFor="taxLabel" error={errors.taxLabel}>
                <Input id="taxLabel" name="taxLabel" defaultValue={values.taxLabel} />
              </Field>
            </div>
          </Card>
          <Card title="Stock at the till">
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" name="blockSaleBeyondStock" defaultChecked={values.blockSaleBeyondStock} className="mt-0.5 size-5 accent-brand-red" />
              <span>
                <span className="font-semibold text-navy-900">Do not sell more than the stock left</span>
                <span className="mt-0.5 block text-muted">
                  Bills, delivery orders and order tickets are stopped when they ask for more than the branch has. Items that were never stocked at the branch are not limited. Sales saved offline are always accepted when they sync (they already happened).
                </span>
              </span>
            </label>
          </Card>
          <div className="flex justify-end">
            <button type="submit" disabled={pending} className={btn("primary")}>
              {pending ? "Saving…" : "Save settings"}
            </button>
          </div>
        </>
      )}
    </ActionForm>
  );
}
