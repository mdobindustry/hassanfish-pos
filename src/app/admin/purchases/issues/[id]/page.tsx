import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { Card, Notice, PageHeader } from "@/components/ui";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { dateTime } from "@/lib/dates";
import { stockQty } from "@/features/inventory/units";
import { DESTINATION_LABEL, entityAudit, getIssue } from "@/features/purchases/queries";
import { cancelIssueAction } from "@/features/purchases/actions";
import { baseUnitOf, bulkQty, issueNo } from "@/features/purchases/units";
import { readyName } from "@/features/purchases/components/issue-table";
import { MovementTable } from "@/features/purchases/components/movement-table";
import { AuditTrail } from "@/features/purchases/components/audit-trail";
import { PrintPageButton } from "@/features/inventory/components/print-page-button";

export const metadata: Metadata = { title: "Raw stock issue" };

export default async function IssueDetailPage({ params }: PageProps<"/admin/purchases/issues/[id]">) {
  const user = await requirePermission("purchase.view");
  const { id } = await params;
  const [r, audit] = await Promise.all([getIssue(id), entityAudit("RawIssue", id)]);
  if (!r) notFound();
  const no = issueNo(r.number);
  const ready = readyName(r);
  const row = (label: string, value: React.ReactNode, testId?: string) => (
    <div className="flex justify-between gap-3 border-b border-line py-2 last:border-0">
      <dt className="text-muted">{label}</dt>
      <dd className="text-end font-semibold" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
  return (
    <div className="max-w-4xl">
      <PageHeader title={`${no} — ${r.item.name}`} back={{ href: "/admin/purchases/issues", label: "Issue history" }} actions={<PrintPageButton />} />
      {r.cancelledAt && <Notice tone="error">Cancelled on {dateTime.format(r.cancelledAt)} — {r.cancelReason}. Raw stock was put back{ready ? " and the ready stock was taken off the branch" : ""}.</Notice>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Issue">
          <dl className="text-sm">
            {row("Issue no.", no)}
            {row("Date & time", dateTime.format(r.issuedAt))}
            {row("Raw item", <Link href={`/admin/purchases/items/${r.item.id}`} className="hover:underline">{r.item.name}</Link>)}
            {row("Quantity issued", <>{bulkQty(r.quantity.toString(), r.unit)}{r.unit !== baseUnitOf(r.unit) && <span className="font-normal text-muted"> = {bulkQty(r.baseQuantity.toString(), baseUnitOf(r.unit))}</span>}</>, "issue-qty")}
            {row("Went to", r.destination === "BRANCH" && r.branch ? r.branch.name : DESTINATION_LABEL[r.destination])}
            {ready && row("Ready item", ready)}
            {r.outputQuantity && row("Ready quantity", r.product ? stockQty(r.outputQuantity.toString(), r.product.unit, r.product.unitLabel) : r.outputQuantity.toString(), "issue-output")}
            {row("Responsible", `${r.createdBy.name} · ${dateTime.format(r.createdAt)}`)}
            {r.notes && row("Notes", r.notes)}
          </dl>
        </Card>
        <div className="space-y-4">
          {can(user, "purchase.manage") && !r.cancelledAt && (
            <Card title="Entered by mistake?">
              <ConfirmButton
                label="Cancel this issue"
                title={`Cancel ${no}?`}
                message={
                  <>
                    <p>{bulkQty(r.quantity.toString(), r.unit)} goes back into {r.item.name} raw stock.</p>
                    {ready && r.outputQuantity && r.product && r.branch && (
                      <p>
                        {stockQty(r.outputQuantity.toString(), r.product.unit, r.product.unitLabel)} {ready} is taken off {r.branch.name}&apos;s stock (it may go below zero if it was already sold).
                      </p>
                    )}
                  </>
                }
                confirmLabel="Cancel issue"
                reason="Reason"
                danger
                variant="danger"
                testId="cancel-issue"
                run={cancelIssueAction.bind(null, r.id)}
              />
            </Card>
          )}
          <Card title="History">
            <AuditTrail entries={audit} />
          </Card>
        </div>
      </div>
      <section className="mt-6">
        <h2 className="mb-2 text-lg font-bold text-navy-900">Raw stock movements</h2>
        <MovementTable rows={r.movements} unit={r.item.unit} showRef={false} />
      </section>
    </div>
  );
}
