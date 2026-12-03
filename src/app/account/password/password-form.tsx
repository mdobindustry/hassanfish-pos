"use client";

import { useActionState } from "react";
import { changePasswordAction, type PasswordState } from "@/features/auth/actions";

const field = "mt-1 block h-12 w-full rounded-xl border border-line px-4 text-base outline-none focus:border-navy-700 focus:ring-2 focus:ring-navy-700/15";

export function PasswordForm() {
  const [state, action, pending] = useActionState<PasswordState, FormData>(changePasswordAction, {});
  return (
    <form action={action} className="space-y-4">
      {state.error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-medium text-red-800">{state.error}</p>}
      <label className="block text-sm font-semibold">
        Current password
        <input name="current" type="password" autoComplete="current-password" required className={field} />
      </label>
      <label className="block text-sm font-semibold">
        New password
        <input name="next" type="password" autoComplete="new-password" required minLength={8} className={field} />
        <span className="mt-1 block text-xs font-normal text-muted">At least 8 characters, with letters and a number.</span>
      </label>
      <label className="block text-sm font-semibold">
        New password again
        <input name="confirm" type="password" autoComplete="new-password" required className={field} />
      </label>
      <button type="submit" disabled={pending} className="h-12 w-full rounded-xl bg-navy-900 font-bold text-white hover:bg-navy-800 disabled:opacity-60">
        {pending ? "Saving…" : "Save new password"}
      </button>
    </form>
  );
}
