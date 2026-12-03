import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { PageHeader } from "@/components/ui";
import { BranchForm } from "@/features/branches/components/branch-form";

export const metadata: Metadata = { title: "Add branch" };

export default async function NewBranchPage() {
  await requirePermission("branch.manage");
  return (
    <div className="max-w-3xl">
      <PageHeader title="Add branch" back={{ href: "/admin/branches", label: "Branches" }} />
      <BranchForm values={{ code: "", name: "", city: "", address: "", phone: "", managerName: "", isActive: true, codeLocked: false }} />
    </div>
  );
}
