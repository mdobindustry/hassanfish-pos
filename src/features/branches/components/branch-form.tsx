"use client";

import { saveBranchAction } from "@/features/branches/actions";
import { ActionForm } from "@/components/ui/action-form";
import { btn, Card, Checkbox, Field, Input } from "@/components/ui";

export type BranchValues = { id?: string; code: string; name: string; city: string; address: string; phone: string; managerName: string; isActive: boolean; codeLocked: boolean };

export function BranchForm({ values }: { values: BranchValues }) {
  return (
    <ActionForm action={saveBranchAction}>
      {({ errors, pending }) => (
        <>
          {values.id && <input type="hidden" name="id" value={values.id} />}
          <Card title="Branch details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Branch name" htmlFor="name" error={errors.name} required>
                <Input id="name" name="name" defaultValue={values.name} aria-invalid={!!errors.name} placeholder="e.g. Lahore — Shaukat Town" />
              </Field>
              <Field label="Receipt code" htmlFor="code" error={errors.code} required hint={values.codeLocked ? "Locked: receipts were already issued with this code." : "2–6 letters. Receipts are numbered CODE-000001."}>
                <Input id="code" name="code" defaultValue={values.code} readOnly={values.codeLocked} aria-invalid={!!errors.code} placeholder="LHR" className="uppercase" />
              </Field>
              <Field label="City" htmlFor="city" error={errors.city} required>
                <Input id="city" name="city" defaultValue={values.city} aria-invalid={!!errors.city} />
              </Field>
              <Field label="Phone (printed on receipts)" htmlFor="phone" error={errors.phone}>
                <Input id="phone" name="phone" defaultValue={values.phone} inputMode="tel" aria-invalid={!!errors.phone} />
              </Field>
              <Field label="Address (printed on receipts)" htmlFor="address" error={errors.address}>
                <Input id="address" name="address" defaultValue={values.address} />
              </Field>
              <Field label="Manager name" htmlFor="managerName" error={errors.managerName}>
                <Input id="managerName" name="managerName" defaultValue={values.managerName} />
              </Field>
            </div>
            <div className="mt-4">
              <Checkbox name="isActive" defaultChecked={values.isActive} label="Active" hint="Inactive branches cannot be selected at the till; their records are kept." />
            </div>
          </Card>
          <div className="flex justify-end">
            <button type="submit" disabled={pending} className={btn("primary")}>
              {pending ? "Saving…" : "Save branch"}
            </button>
          </div>
        </>
      )}
    </ActionForm>
  );
}
