"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "@/features/auth/actions";

const field = "mt-1 block h-12 w-full rounded-xl border border-line bg-white px-4 text-base outline-none focus:border-navy-700 focus:ring-2 focus:ring-navy-700/15";

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, {});
  return (
    <form action={action} className="space-y-4">
      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
          {state.error}
        </p>
      )}
      <label className="block text-sm font-semibold text-ink">
        Username
        <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required className={field} />
      </label>
      <label className="block text-sm font-semibold text-ink">
        Password
        <input name="password" type="password" autoComplete="current-password" required className={field} />
      </label>
      <button type="submit" disabled={pending} className="h-12 w-full rounded-xl bg-brand-red text-base font-bold text-white transition hover:bg-brand-red-dark disabled:opacity-60">
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
