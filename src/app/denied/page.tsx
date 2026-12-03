import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth/guard";
import { AuthShell } from "@/components/layout/auth-shell";

export const metadata: Metadata = { title: "Not allowed" };

export default async function DeniedPage() {
  const user = await requireUser();
  return (
    <AuthShell title="Not allowed" subtitle="Your account does not have permission for that page or branch.">
      <Link href={user.role === "AUDITOR" ? "/admin" : "/"} className="inline-flex h-11 items-center rounded-xl bg-navy-900 px-5 font-semibold text-white">
        Go back
      </Link>
    </AuthShell>
  );
}
