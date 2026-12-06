"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { cancelTicketAction } from "@/features/orders/actions";

export function CancelTicketButton({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        confirm(`Cancel order ${label}?`) &&
        start(async () => {
          const r = await cancelTicketAction(id);
          if (!r.ok) alert(r.error);
          router.refresh();
        })
      }
      className="h-12 rounded-xl border border-line px-4 text-sm font-semibold text-brand-red disabled:opacity-50"
    >
      Cancel
    </button>
  );
}
