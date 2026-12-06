"use client";

import { ConfirmButton } from "@/components/ui/confirm-button";
import { deleteUserAction, restoreUserAction, setUserActiveAction } from "@/features/users/actions";

export function UserActions({ id, name, active, deleted, self, hasHistory }: { id: string; name: string; active: boolean; deleted: boolean; self: boolean; hasHistory: boolean }) {
  if (self) return <p className="text-sm text-muted">This is your own account: you cannot deactivate or delete yourself.</p>;
  if (deleted)
    return (
      <div className="flex flex-wrap gap-2">
        <ConfirmButton label="Restore user" title={`Restore ${name}?`} message={<p>The user comes back to the list, still deactivated. Activate them when they should sign in again.</p>} confirmLabel="Restore" run={() => restoreUserAction(id)} testId="restore-user" />
      </div>
    );
  return (
    <div className="flex flex-wrap gap-2">
      {active ? (
        <ConfirmButton
          label="Deactivate"
          title={`Deactivate ${name}?`}
          message={<p>{name} is signed out at once and cannot sign in. All their bills, orders and payments stay exactly as they are. You can activate them again later.</p>}
          confirmLabel="Deactivate"
          danger
          run={() => setUserActiveAction(id, false)}
          testId="deactivate-user"
        />
      ) : (
        <ConfirmButton label="Activate" title={`Activate ${name}?`} message={<p>{name} can sign in again with their current password.</p>} confirmLabel="Activate" run={() => setUserActiveAction(id, true)} testId="activate-user" />
      )}
      <ConfirmButton
        label="Delete user"
        variant="danger"
        danger
        title={`Delete ${name}?`}
        message={
          hasHistory ? (
            <>
              <p>
                <strong>{name} has bills, orders, payments or other history.</strong> That history is never deleted.
              </p>
              <p>The user will be deactivated and moved to the <strong>Deleted</strong> list. Every old record keeps showing their name. You can restore them later.</p>
              <p className="text-muted">Tip: if they may come back, just Deactivate instead.</p>
            </>
          ) : (
            <p>{name} has never made a sale or any other record, so the user is removed permanently. This cannot be undone.</p>
          )
        }
        confirmLabel={hasHistory ? "Delete (keep history)" : "Delete permanently"}
        run={() => deleteUserAction(id)}
        testId="delete-user"
      />
    </div>
  );
}
