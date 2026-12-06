import { d, formatRs } from "@/lib/calculations/money";

/** Balance with its meaning: red = customer owes, green = advance, plain = settled. */
export function BalanceText({ value, big }: { value: string; big?: boolean }) {
  const v = d(value);
  const cls = big ? "text-2xl font-extrabold sm:text-3xl" : "font-bold";
  if (v.greaterThan(0)) return <span className={`${cls} tabular-nums text-brand-red`}>{formatRs(value)}</span>;
  if (v.lessThan(0))
    return (
      <span className={`${cls} tabular-nums text-emerald-700`}>
        {formatRs(v.abs().toFixed(2))} <span className="text-xs font-semibold">advance</span>
      </span>
    );
  return <span className={`${cls} tabular-nums text-muted`}>{formatRs(value)}</span>;
}

export function StatCard({ label, value, tone, hint, testId }: { label: string; value: string; tone?: "red" | "green"; hint?: string; testId?: string }) {
  const color = tone === "red" ? "text-brand-red" : tone === "green" ? "text-emerald-700" : "text-navy-900";
  return (
    <div className="rounded-2xl border border-line bg-white p-3 shadow-[var(--shadow-card)] sm:p-4">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className={`mt-1 truncate text-lg font-extrabold tabular-nums sm:text-xl ${color}`} data-testid={testId}>
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}
