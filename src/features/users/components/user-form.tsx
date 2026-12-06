"use client";

import { saveUserAction } from "@/features/users/actions";
import { ActionForm } from "@/components/ui/action-form";
import { btn, Card, Checkbox, Field, Input, Select } from "@/components/ui";
import { useState } from "react";
import { ADJUSTABLE, ROLE_LABEL, rolePermissions, type Permission, type Role } from "@/lib/permissions";

export type UserValues = { id?: string; username: string; name: string; phone?: string | null; email?: string | null; role: Role; isActive: boolean; branchIds: string[]; grants?: string[]; revokes?: string[] };

const ROLE_HINT: Record<Role, string> = {
  SUPER_ADMIN: "Everything: all branches, users, products, stock, reports, hotel accounts and settings.",
  BRANCH_MANAGER: "Branch dashboard: sales, stock, reports and hotel orders of their branches; manages cashiers and order takers.",
  CASHIER: "Till only: billing, payments, delivery orders and printing. No admin dashboard.",
  ORDER_TAKER: "Takes phone / WhatsApp / counter orders on one screen: picks products, records the payment and prints the bill or delivery slip. Untick “Billing & payments” below to send orders to a cashier instead.",
  AUDITOR: "Read-only: reports, sales, stock, accounts and audit log.",
};

/** Ticked = the user has it. Starts from the role's defaults; changes are saved per user. */
function effective(role: Role, grants: string[] = [], revokes: string[] = []) {
  const base = rolePermissions(role);
  return new Set(ADJUSTABLE.map((a) => a.perm).filter((p) => (base.has(p) || grants.includes(p)) && !revokes.includes(p)));
}

export function UserForm({ values, roles, branches, grantable }: { values: UserValues; roles: Role[]; branches: { id: string; name: string; code: string }[]; grantable: Permission[] }) {
  const [role, setRole] = useState<Role>(values.role);
  const [perms, setPerms] = useState<Set<Permission>>(() => effective(values.role, values.grants, values.revokes));
  const defaults = rolePermissions(role);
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
              <Field label="Phone" htmlFor="phone" error={errors.phone} hint="Optional">
                <Input id="phone" name="phone" type="tel" inputMode="tel" defaultValue={values.phone ?? ""} placeholder="0300 1234567" aria-invalid={!!errors.phone} />
              </Field>
              <Field label="Email" htmlFor="email" error={errors.email} hint="Optional">
                <Input id="email" name="email" type="email" defaultValue={values.email ?? ""} aria-invalid={!!errors.email} />
              </Field>
              <Field label="Role" htmlFor="role" error={errors.role} required>
                <Select
                  id="role"
                  name="role"
                  value={role}
                  onChange={(e) => {
                    const r = e.target.value as Role;
                    setRole(r);
                    setPerms(r === values.role ? effective(r, values.grants, values.revokes) : effective(r));
                  }}
                >
                  {roles.map((r) => (
                    <option key={r} value={r}>{ROLE_LABEL[r]}</option>
                  ))}
                </Select>
              </Field>
              <p className="rounded-lg bg-navy-100/60 px-3 py-2 text-sm text-navy-900 sm:col-span-2" data-testid="role-hint">{ROLE_HINT[role]}</p>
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
          {role !== "SUPER_ADMIN" && (
            <Card title="Permissions" description="Ticked boxes are what this person can do. They start from the role; change any box for this user only. Checked on the server for every action.">
              <div className="grid gap-2 sm:grid-cols-2" data-testid="perm-list">
                {ADJUSTABLE.map((a) => {
                  const on = perms.has(a.perm);
                  const locked = !grantable.includes(a.perm);
                  return (
                    <label key={a.perm} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${on ? "border-emerald-300 bg-emerald-50/60" : "border-line bg-white"} ${locked ? "opacity-50" : ""}`}>
                      <input
                        type="checkbox"
                        name="perms"
                        value={a.perm}
                        checked={on}
                        disabled={locked}
                        onChange={(e) => {
                          const next = new Set(perms);
                          if (e.target.checked) next.add(a.perm);
                          else next.delete(a.perm);
                          setPerms(next);
                        }}
                        className="mt-0.5 size-5 accent-emerald-600"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-ink">
                          {a.label}
                          {defaults.has(a.perm) !== on && <span className="ms-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">changed</span>}
                        </span>
                        {a.hint && <span className="block text-xs text-muted">{a.hint}</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
            </Card>
          )}
          <Card title="Branches" description="Cashiers, order takers and managers can only work in, and see data of, the branches ticked here.">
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
