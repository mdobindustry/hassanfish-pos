import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { selectBranchAction, logoutAction } from "@/features/auth/actions";
import { AuthShell } from "@/components/layout/auth-shell";
import { param } from "@/lib/search-params";
import { can } from "@/lib/permissions";

export const metadata: Metadata = { title: "Choose branch" };

export default async function BranchPage({ searchParams }: PageProps<"/branch">) {
  const user = await requireUser();
  const sp = await searchParams;
  const branches = await db.branch.findMany({ where: { id: { in: user.branchIds }, isActive: true }, orderBy: { name: "asc" } });
  return (
    <AuthShell title={`Hello, ${user.name}`} subtitle="Choose the branch you are working at today.">
      {param(sp, "error") && <p role="alert" className="mb-3 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">That branch is not assigned to you.</p>}
      {branches.length === 0 ? (
        <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {user.role === "SUPER_ADMIN" ? "No active branch yet. Add one in Admin → Branches." : "No branch is assigned to your account yet. Please ask your manager."}
        </p>
      ) : (
        <ul className="space-y-2">
          {branches.map((b) => (
            <li key={b.id}>
              <form action={selectBranchAction}>
                <input type="hidden" name="branchId" value={b.id} />
                <input type="hidden" name="next" value={param(sp, "next") ?? ""} />
                <button
                  type="submit"
                  aria-current={user.branch?.id === b.id ? "true" : undefined}
                  className="flex w-full items-center justify-between rounded-xl border border-line px-4 py-3.5 text-start transition hover:border-navy-700 hover:bg-navy-100/50 aria-[current]:border-navy-900 aria-[current]:bg-navy-100"
                >
                  <span>
                    <span className="block font-bold text-navy-900">{b.name}</span>
                    <span className="text-sm text-muted">{b.city}</span>
                  </span>
                  <span className="rounded-md bg-navy-900 px-2 py-0.5 text-xs font-bold text-white">{b.code}</span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-5 flex justify-between text-sm">
        {can(user, "admin.view") ? <Link href="/admin" className="font-semibold text-navy-900 hover:underline">Admin dashboard</Link> : <span />}
        <form action={logoutAction}>
          <button className="font-semibold text-brand-red hover:underline">Sign out</button>
        </form>
      </div>
    </AuthShell>
  );
}
