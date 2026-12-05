import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export const inputClass =
  "block w-full rounded-lg border border-line bg-white px-3 py-2.5 text-base sm:py-2 sm:text-sm text-ink shadow-xs outline-none transition placeholder:text-muted/70 focus:border-navy-700 focus:ring-2 focus:ring-navy-700/15 disabled:bg-offwhite aria-invalid:border-brand-red";

export function PageHeader({ title, description, actions, back }: { title: string; description?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6 sm:gap-4">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-1 inline-block text-sm font-semibold text-muted hover:text-navy-900">
            ← {back.label}
          </Link>
        )}
        <h1 className="text-xl font-bold text-navy-900 sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, description, children, className = "", actions }: { title?: string; description?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={`rounded-2xl border border-line bg-white p-4 sm:p-5 shadow-[var(--shadow-card)] ${className}`}>
      {(title || actions) && (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            {title && <h2 className="font-bold text-navy-900">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Field({ label, htmlFor, hint, error, children, required }: { label: string; htmlFor?: string; hint?: ReactNode; error?: string; children: ReactNode; required?: boolean }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-sm font-semibold text-ink">
        {label}
        {required && <span className="text-brand-red"> *</span>}
      </label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-muted">{hint}</p>}
      {error && (
        <p className="mt-1 text-xs font-semibold text-brand-red" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Input(props: ComponentProps<"input">) {
  return <input {...props} className={`${inputClass} ${props.className ?? ""}`} />;
}
export function Textarea(props: ComponentProps<"textarea">) {
  return <textarea rows={4} {...props} className={`${inputClass} ${props.className ?? ""}`} />;
}
export function Select(props: ComponentProps<"select">) {
  return <select {...props} className={`${inputClass} pe-8 ${props.className ?? ""}`} />;
}

export function Checkbox({ label, hint, ...props }: ComponentProps<"input"> & { label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-white p-3 hover:border-navy-700/40">
      <input type="checkbox" {...props} className="mt-0.5 size-4 accent-brand-red" />
      <span>
        <span className="block text-sm font-semibold text-ink">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

const btnBase = "inline-flex items-center justify-center gap-2 rounded-lg px-4 h-11 sm:h-10 text-sm font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap";
const btnVariants = {
  primary: "bg-brand-red text-white hover:bg-brand-red-dark shadow-sm shadow-brand-red/20",
  secondary: "bg-navy-900 text-white hover:bg-navy-800",
  outline: "border border-line bg-white text-navy-900 hover:border-navy-700",
  danger: "border border-brand-red/30 bg-white text-brand-red hover:bg-brand-red hover:text-white",
  ghost: "text-navy-900 hover:bg-navy-100",
};
export type BtnVariant = keyof typeof btnVariants;
export function btn(variant: BtnVariant = "primary", extra = "") {
  return `${btnBase} ${btnVariants[variant]} ${extra}`;
}
export function LinkButton({ href, variant = "primary", children, className = "" }: { href: string; variant?: BtnVariant; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={btn(variant, className)}>
      {children}
    </Link>
  );
}

const badgeTones = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  gray: "bg-gray-100 text-gray-600 ring-gray-500/20",
  amber: "bg-amber-50 text-amber-800 ring-amber-600/20",
  red: "bg-red-50 text-red-700 ring-red-600/20",
  blue: "bg-sky-50 text-sky-700 ring-sky-600/20",
};
export function Badge({ tone = "gray", children }: { tone?: keyof typeof badgeTones; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${badgeTones[tone]}`}>{children}</span>;
}

export function ActiveBadge({ active }: { active: boolean }) {
  return <Badge tone={active ? "green" : "gray"}>{active ? "Active" : "Inactive"}</Badge>;
}

export function Notice({ tone = "success", children }: { tone?: "success" | "error" | "info"; children: ReactNode }) {
  const cls =
    tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : tone === "error" ? "border-red-200 bg-red-50 text-red-800" : "border-sky-200 bg-sky-50 text-sky-800";
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`mb-4 rounded-lg border px-4 py-3 text-sm font-medium ${cls}`}>
      {children}
    </div>
  );
}

export function Table({ head, children, empty }: { head: ReactNode; children: ReactNode; empty?: ReactNode }) {
  return (
    <div className="rtable-wrap overflow-x-auto rounded-2xl border border-line bg-white shadow-[var(--shadow-card)]">
      <table className="rtable w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-line bg-offwhite text-xs font-semibold tracking-wide text-muted uppercase">{head}</thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
      {empty}
    </div>
  );
}
export const th = "px-4 py-3 font-semibold";
export const td = "px-4 py-3 align-middle";
