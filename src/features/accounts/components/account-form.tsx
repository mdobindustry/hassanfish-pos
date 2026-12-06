"use client";

import { saveAccountAction } from "@/features/accounts/actions";
import { ActionForm } from "@/components/ui/action-form";
import { btn, Card, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { ACCOUNT_KINDS, KIND_LABEL } from "@/features/accounts/format";

export type AccountValues = {
  id?: string;
  name: string;
  kind: string;
  contactName: string;
  phone: string;
  whatsapp: string;
  address: string;
  location: string;
  mapsUrl: string;
  openedOn: string;
  openingBalance: string;
  branchId: string;
  isActive: boolean;
  notes: string;
};

export function AccountForm({ values, branches, hasActivity }: { values: AccountValues; branches: { id: string; name: string }[]; hasActivity?: boolean }) {
  return (
    <ActionForm action={saveAccountAction}>
      {({ errors, pending }) => (
        <>
          {values.id && <input type="hidden" name="id" value={values.id} />}
          <Card title="Business">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Hotel / restaurant name" htmlFor="name" error={errors.name} required>
                <Input id="name" name="name" defaultValue={values.name} aria-invalid={!!errors.name} placeholder="e.g. Shalimar Grand Hotel" autoFocus={!values.id} />
              </Field>
              <Field label="Type" htmlFor="kind" error={errors.kind}>
                <Select id="kind" name="kind" defaultValue={values.kind}>
                  {ACCOUNT_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABEL[k]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Owner / manager name" htmlFor="contactName" error={errors.contactName}>
                <Input id="contactName" name="contactName" defaultValue={values.contactName} />
              </Field>
              <Field label="Account opening date" htmlFor="openedOn" error={errors.openedOn} required>
                <Input id="openedOn" name="openedOn" type="date" defaultValue={values.openedOn} aria-invalid={!!errors.openedOn} />
              </Field>
            </div>
          </Card>
          <Card title="Contact & location">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Contact number" htmlFor="phone" error={errors.phone}>
                <Input id="phone" name="phone" defaultValue={values.phone} inputMode="tel" aria-invalid={!!errors.phone} placeholder="03xx-xxxxxxx" />
              </Field>
              <Field label="WhatsApp number" htmlFor="whatsapp" error={errors.whatsapp}>
                <Input id="whatsapp" name="whatsapp" defaultValue={values.whatsapp} inputMode="tel" aria-invalid={!!errors.whatsapp} />
              </Field>
              <Field label="Address" htmlFor="address" error={errors.address}>
                <Input id="address" name="address" defaultValue={values.address} />
              </Field>
              <Field label="Business location / area" htmlFor="location" error={errors.location}>
                <Input id="location" name="location" defaultValue={values.location} placeholder="e.g. Gulberg III, Lahore" />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Google Maps link" htmlFor="mapsUrl" error={errors.mapsUrl} hint="Open the place in Google Maps → Share → Copy link.">
                  <Input id="mapsUrl" name="mapsUrl" defaultValue={values.mapsUrl} inputMode="url" aria-invalid={!!errors.mapsUrl} placeholder="https://maps.app.goo.gl/…" />
                </Field>
              </div>
            </div>
          </Card>
          <Card title="Account">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Previous balance (Rs)"
                htmlFor="openingBalance"
                error={errors.openingBalance}
                hint={hasActivity ? "Changing this changes the balance of every statement. The change is recorded in the audit log." : "Amount the customer already owed when the account was opened. Use a minus sign for an advance."}
              >
                <Input id="openingBalance" name="openingBalance" defaultValue={values.openingBalance} inputMode="decimal" aria-invalid={!!errors.openingBalance} />
              </Field>
              <Field label="Usual supplying branch" htmlFor="branchId" error={errors.branchId} hint="Pre-selected on new orders. Stock is taken from the branch chosen on each order.">
                <Select id="branchId" name="branchId" defaultValue={values.branchId}>
                  <option value="">— Choose on each order —</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <Field label="Notes" htmlFor="notes" error={errors.notes}>
                  <Textarea id="notes" name="notes" rows={3} defaultValue={values.notes} placeholder="Delivery timings, agreed rates, credit limit…" />
                </Field>
              </div>
            </div>
            <div className="mt-4">
              <Checkbox name="isActive" defaultChecked={values.isActive} label="Active" hint="Inactive accounts cannot get new orders. Their ledger and payments are kept." />
            </div>
          </Card>
          <div className="flex justify-end">
            <button type="submit" disabled={pending} className={btn("primary", "w-full sm:w-auto")}>
              {pending ? "Saving…" : values.id ? "Save changes" : "Create account"}
            </button>
          </div>
        </>
      )}
    </ActionForm>
  );
}
