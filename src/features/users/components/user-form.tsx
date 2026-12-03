"use client";

import { saveUserAction } from "@/features/users/actions";
import { ActionForm } from "@/components/ui/action-form";
import { btn, Card, Checkbox, Field, Input, Select } from "@/components/ui";
import { ROLE_LABEL, type Role } from "@/lib/permissions";

export type UserValues = { id?: string; username: string; name: string; role: Role; isActive: boolean; branchIds: string[] };

export function UserForm({ values, roles, branches }: { values: UserValues; roles: Role[]; branches: { id: string; name: string; code: string }[] }) {
  return (
    <ActionForm action={saveUserAction}>
      {({ errors, pending }) => (
        <>
          {values.id && <input type="hidden" name="id" value={values.id} />}
          <Card title="Account">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="name" error={errors.name} required>
                <Input id="name" name="name" defaultValue={values.name} aria-invalid={!!errors.name} />
              </Field>
              <Field label="Username (for sign-in)" htmlFor="username" error={errors.username} required hint="Lowercase, e.g. ali.lhr">
                <Input id="username" name="username" defaultValue={values.username} autoCapitalize="none" spellCheck={false} aria-invalid={!!errors.username} />
              </Field>
              <Field label="Role" htmlFor="role" error={errors.role} required>
                <Select id="role" name="role" defaultValue={values.role}>
                  {roles.map((r) => (
                    <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                  ))}
                </Select>
              </Field>
              <Field
                label={values.id ? "New temporary password (optional)" : "Temporary password"}
                htmlFor="password"
                error={errors.password}
                required={!values.id}
                hint="At least 8 characters with a number. The user must change it at first sign-in."
              >
                <Input id="password" name="password" type="text" autoComplete="new-password" aria-invalid={!!errors.password} />
              </Field>
            </div>
            <div className="mt-4">
              <Checkbox name="isActive" defaultChecked={values.isActive} label="Active" hint="Inactive users cannot sign in. Their sales history is kept." />
            </div>
          </Card>
          <Card title="Branches" description="Cashiers and managers can only sell in, and see data of, the branches ticked here.">
            {errors.branchIds && <p className="mb-2 text-sm font-semibold text-brand-red">{errors.branchIds}</p>}
            {branches.length === 0 ? (
              <p className="text-sm text-muted">No active branches yet.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {branches.map((b) => (
                  <Checkbox key={b.id} name="branchIds" value={b.id} defaultChecked={values.branchIds.includes(b.id)} label={`${b.name} (${b.code})`} />
                ))}
              </div>
            )}
          </Card>
          <div className="flex justify-end">
            <button type="submit" disabled={pending} className={btn("primary")}>
              {pending ? "Saving…" : "Save user"}
            </button>
          </div>
        </>
      )}
    </ActionForm>
  );
}
