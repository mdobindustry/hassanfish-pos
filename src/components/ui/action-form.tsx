"use client";

import { startTransition, useActionState, type ReactNode } from "react";
import type { FormState } from "@/lib/form-state";
import { Notice } from "@/components/ui";

/**
 * Form wrapper for server actions that keeps typed values after an error (no automatic reset)
 * and shows the action's success/error message. Children get the field errors.
 */
export function ActionForm({
  action: serverAction,
  children,
  className = "space-y-6",
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  children: (s: { errors: Record<string, string>; pending: boolean }) => ReactNode;
  className?: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(serverAction, {});
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
      className={className}
      noValidate
    >
      {state.ok && state.message && <Notice>{state.message}</Notice>}
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {children({ errors: state.fieldErrors ?? {}, pending })}
    </form>
  );
}
