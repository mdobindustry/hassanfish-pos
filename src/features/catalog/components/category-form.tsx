"use client";

import { saveCategoryAction } from "@/features/catalog/actions";
import { ActionForm } from "@/components/ui/action-form";
import { btn, Checkbox, Field, Input } from "@/components/ui";

export function CategoryForm({ values }: { values: { id?: string; name: string; nameUr: string; sortOrder: number; isActive: boolean } }) {
  return (
    <ActionForm action={saveCategoryAction} className="space-y-4">
      {({ errors, pending }) => (
        <>
          {values.id && <input type="hidden" name="id" value={values.id} />}
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_100px]">
            <Field label="Name" htmlFor="name" error={errors.name} required>
              <Input id="name" name="name" defaultValue={values.name} placeholder="e.g. Fresh Fish" aria-invalid={!!errors.name} />
            </Field>
            <Field label="Urdu name" htmlFor="nameUr">
              <Input id="nameUr" name="nameUr" defaultValue={values.nameUr} dir="rtl" lang="ur" />
            </Field>
            <Field label="Order" htmlFor="sortOrder">
              <Input id="sortOrder" name="sortOrder" type="number" min={0} max={999} defaultValue={values.sortOrder} />
            </Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Checkbox name="isActive" defaultChecked={values.isActive} label="Show at the till" />
            <button type="submit" disabled={pending} className={btn("primary")}>
              {pending ? "Saving…" : values.id ? "Save category" : "Add category"}
            </button>
          </div>
        </>
      )}
    </ActionForm>
  );
}
