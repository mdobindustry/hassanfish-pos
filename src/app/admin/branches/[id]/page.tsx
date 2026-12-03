import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { db } from "@/lib/db/client";
import { Notice, PageHeader } from "@/components/ui";
import { BranchForm } from "@/features/branches/components/branch-form";
import { param } from "@/lib/search-params";

export const metadata: Metadata = { title: "Edit branch" };

export default async function EditBranchPage({ params, searchParams }: PageProps<"/admin/branches/[id]">) {
  await requirePermission("branch.manage");
  const { id } = await params;
  const b = await db.branch.findUnique({ where: { id } });
  if (!b) notFound();
  return (
    <div className="max-w-3xl">
      <PageHeader title={b.name} back={{ href: "/admin/branches", label: "Branches" }} description={`Receipt code ${b.code} · ${b.receiptCounter} receipt(s) issued`} />
      {param(await searchParams, "saved") && <Notice>Branch created.</Notice>}
      <BranchForm
        values={{ id: b.id, code: b.code, name: b.name, city: b.city, address: b.address ?? "", phone: b.phone ?? "", managerName: b.managerName ?? "", isActive: b.isActive, codeLocked: b.receiptCounter > 0 }}
      />
    </div>
  );
}
