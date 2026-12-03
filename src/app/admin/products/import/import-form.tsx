"use client";

import { useActionState } from "react";
import { importProductsAction, type ImportState } from "@/features/catalog/import-action";
import { btn, Notice } from "@/components/ui";

export function ImportForm() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importProductsAction, {});
  return (
    <form action={action} className="space-y-4">
      {state.ok && <Notice>{state.message}</Notice>}
      {state.errors && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-semibold">Nothing was imported. Fix these and try again:</p>
          <ul className="mt-2 list-disc space-y-1 ps-5">{state.errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      <input type="file" name="file" accept=".csv,text/csv" required className="block w-full text-sm file:me-3 file:rounded-lg file:border-0 file:bg-navy-900 file:px-4 file:py-2 file:font-semibold file:text-white" />
      <button type="submit" disabled={pending} className={btn("primary")}>{pending ? "Importing…" : "Import"}</button>
    </form>
  );
}
