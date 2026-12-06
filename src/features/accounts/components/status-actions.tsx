"use client";

import { ConfirmButton } from "@/components/ui/confirm-button";
import { deleteAccountAction, setAccountStatusAction } from "@/features/accounts/actions";

/** Activate / Deactivate / Archive / Delete with warnings. Never touches orders, payments or the ledger. */
export function AccountStatusActions({ id, name, active, archived, balance, blockers }: { id: string; name: string; active: boolean; archived: boolean; balance: string; blockers: string[] }) {
  const owes = Number(balance) > 0;
  const advance = Number(balance) < 0;
  const balanceNote = owes ? (
    <p className="rounded-lg bg-red-50 px-3 py-2 font-semibold text-red-800">Warning: {name} still owes Rs {Number(balance).toLocaleString("en-PK", { minimumFractionDigits: 2 })}. The balance stays on the account and payments can still be received.</p>
  ) : advance ? (
    <p className="rounded-lg bg-amber-50 px-3 py-2 font-semibold text-amber-900">Note: {name} has an advance of Rs {Math.abs(Number(balance)).toLocaleString("en-PK", { minimumFractionDigits: 2 })} with us.</p>
  ) : null;
  return (
    <div className="flex flex-wrap gap-2" data-testid="account-status-actions">
      {!active || archived ? (
        <ConfirmButton label={archived ? "Restore account" : "Activate"} title={`Make ${name} active?`} message={<p>The account appears in the list again and can take new orders.</p>} confirmLabel="Activate" run={() => setAccountStatusAction(id, "active")} testId="activate-account" />
      ) : (
        <ConfirmButton
          label="Deactivate"
          title={`Deactivate ${name}?`}
          message={
            <>
              <p>No new orders can be entered. Payments can still be received. All orders, payments and the ledger stay.</p>
              {balanceNote}
            </>
          }
          confirmLabel="Deactivate"
          run={() => setAccountStatusAction(id, "inactive")}
          check={owes ? "I understand this account still owes money" : undefined}
          testId="deactivate-account"
        />
      )}
      {!archived && (
        <ConfirmButton
          label="Archive"
          title={`Archive ${name}?`}
          message={
            <>
              <p>For a customer who stopped doing business with us. The account is hidden from the normal list and takes no new orders.</p>
              <p>
                <strong>Nothing is deleted:</strong> orders, payments, statements and reports keep showing it. You can restore it at any time (Status filter → Archived).
              </p>
              {balanceNote}
            </>
          }
          confirmLabel="Archive"
          run={() => setAccountStatusAction(id, "archived")}
          check={owes ? "I understand this account still owes money" : undefined}
          testId="archive-account"
        />
      )}
      <ConfirmButton
        label="Delete"
        variant="danger"
        danger
        title={`Delete ${name}?`}
        message={
          blockers.length ? (
            <>
              <p className="font-semibold text-red-800">This account cannot be deleted: it has {blockers.join(", ")}.</p>
              <p>Financial history is never deleted. Use <strong>Archive</strong> instead.</p>
            </>
          ) : (
            <p>This account has no orders, payments or balance, so it is removed permanently. This cannot be undone.</p>
          )
        }
        confirmLabel={blockers.length ? (archived ? "Close" : "Archive instead") : "Delete permanently"}
        run={() => (blockers.length ? (archived ? Promise.resolve({ ok: true }) : setAccountStatusAction(id, "archived")) : deleteAccountAction(id))}
        testId="delete-account"
      />
    </div>
  );
}
