"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Dialog } from "@/components/ui/sheet-dialog";
import { btn } from "@/components/ui";
import { cancelAccountOrderAction, fulfilAccountOrderAction, voidPaymentAction } from "@/features/accounts/actions";

/** Asks for a reason, then runs the action (cancel an order, void a payment). */
function ReasonButton({ label, title, warning, confirmLabel, run, small }: { label: string; title: string; warning: string; confirmLabel: string; run: (reason: string) => Promise<{ ok: boolean; error?: string }>; small?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={small ? "text-sm font-semibold text-brand-red hover:underline" : btn("danger")}>
        {label}
      </button>
      {open && (
        <Dialog title={title} onClose={() => setOpen(false)}>
          <p className="mb-3 text-sm text-muted">{warning}</p>
          <label className="block text-sm font-semibold text-ink" htmlFor="reason">
            Reason <span className="text-brand-red">*</span>
          </label>
          <input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus className="mt-1 h-11 w-full rounded-lg border border-line px-3" />
          {error && (
            <p role="alert" className="mt-2 text-sm font-semibold text-brand-red">
              {error}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn("outline")}>
              Keep
            </button>
            <button
              type="button"
              disabled={pending}
              className={btn("primary")}
              onClick={() =>
                start(async () => {
                  const r = await run(reason);
                  if (!r.ok) return setError(r.error ?? "Could not save.");
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              {pending ? "Saving…" : confirmLabel}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function CancelOrderButton({ orderId, delivered }: { orderId: string; delivered: boolean }) {
  return (
    <ReasonButton
      label="Cancel order"
      title="Cancel this order?"
      warning={delivered ? "The order is removed from the balance and its stock goes back to the branch." : "The order is removed. No stock was taken for it yet."}
      confirmLabel="Cancel order"
      run={(reason) => cancelAccountOrderAction(orderId, reason)}
    />
  );
}

export function VoidPaymentButton({ paymentId }: { paymentId: string }) {
  return <ReasonButton small label="Void" title="Void this payment?" warning="The payment stays in the history but no longer reduces the balance." confirmLabel="Void payment" run={(reason) => voidPaymentAction(paymentId, reason)} />;
}

export function FulfilOrderButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className={btn("secondary")}
      onClick={() =>
        confirm("Mark as delivered? The stock is taken from the branch and the amount is added to the balance.") &&
        start(async () => {
          const r = await fulfilAccountOrderAction(orderId);
          if (!r.ok) alert(r.error);
          router.refresh();
        })
      }
    >
      {pending ? "Saving…" : "Mark delivered"}
    </button>
  );
}
