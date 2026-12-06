"use client";

import { useState } from "react";
import { recordPaymentAction } from "@/features/accounts/actions";
import { ActionForm } from "@/components/ui/action-form";
import { btn, Card, Field, Input, Select } from "@/components/ui";
import { NEW_PAYMENT_METHODS, METHOD_LABEL } from "@/lib/payment-methods";

export function PaymentForm({ accountId, today, balance, orders }: { accountId: string; today: string; balance: string; orders: { id: string; label: string }[] }) {
  const [key] = useState(() => crypto.randomUUID());
  return (
    <ActionForm action={recordPaymentAction}>
      {({ errors, pending }) => (
        <>
          <input type="hidden" name="idempotencyKey" value={key} />
          <input type="hidden" name="accountId" value={accountId} />
          <Card title="Payment">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Amount received (Rs)" htmlFor="amount" error={errors.amount} required hint={Number(balance) > 0 ? `Outstanding: Rs ${Number(balance).toLocaleString("en-PK")}` : undefined}>
                <Input id="amount" name="amount" inputMode="decimal" autoFocus aria-invalid={!!errors.amount} className="text-lg font-bold" />
              </Field>
              <Field label="Payment date" htmlFor="paidOn" error={errors.paidOn} required>
                <Input id="paidOn" name="paidOn" type="date" defaultValue={today} max={today} aria-invalid={!!errors.paidOn} />
              </Field>
              <Field label="Method" htmlFor="method" error={errors.method}>
                <Select id="method" name="method" defaultValue="CASH">
                  {NEW_PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {METHOD_LABEL[m]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reference" htmlFor="reference" error={errors.reference} hint="Transaction ID, cheque or receipt number.">
                <Input id="reference" name="reference" />
              </Field>
              <Field label="For order (optional)" htmlFor="orderId" error={errors.orderId} hint="Leave as 'General payment' to apply it to the oldest dues.">
                <Select id="orderId" name="orderId" defaultValue="">
                  <option value="">General payment</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Notes" htmlFor="notes" error={errors.notes}>
                <Input id="notes" name="notes" />
              </Field>
            </div>
          </Card>
          <div className="flex justify-end">
            <button type="submit" disabled={pending} className={btn("primary", "w-full sm:w-auto")}>
              {pending ? "Saving…" : "Save payment"}
            </button>
          </div>
        </>
      )}
    </ActionForm>
  );
}
