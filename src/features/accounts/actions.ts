"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/guard";
import type { FormState } from "@/lib/form-state";
import { cancelOrder, createAccountOrder, deleteAccount, editOrder, fulfilOrder, recordPayment, saveAccount, setAccountStatus, voidPayment, type AccountStatus, type Result } from "./service";

const SIGNED_OUT = { ok: false as const, error: "Your session ended. Sign in again." };
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

export async function saveAccountAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGNED_OUT.error };
  const r = await saveAccount(user, {
    id: str(fd, "id") || undefined,
    name: str(fd, "name"),
    kind: str(fd, "kind"),
    contactName: str(fd, "contactName"),
    phone: str(fd, "phone"),
    whatsapp: str(fd, "whatsapp"),
    address: str(fd, "address"),
    location: str(fd, "location"),
    mapsUrl: str(fd, "mapsUrl"),
    openedOn: str(fd, "openedOn"),
    openingBalance: str(fd, "openingBalance") || "0",
    branchId: str(fd, "branchId"),
    isActive: fd.get("isActive") === "on",
    notes: str(fd, "notes"),
  });
  if (!r.ok) return { error: r.error, fieldErrors: r.fieldErrors };
  revalidatePath("/admin/accounts", "layout");
  redirect(`/admin/accounts/${r.id}?saved=${r.created ? "created" : "1"}`);
}

export async function createAccountOrderAction(input: unknown): Promise<Result<{ id: string; duplicate?: boolean }>> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await createAccountOrder(user, input);
  if (r.ok) revalidatePath("/admin/accounts", "layout");
  return r;
}

export async function editAccountOrderAction(input: unknown): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await editOrder(user, input);
  if (r.ok) revalidatePath("/admin/accounts", "layout");
  return r;
}

export async function fulfilAccountOrderAction(orderId: string): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await fulfilOrder(user, String(orderId));
  if (r.ok) revalidatePath("/admin/accounts", "layout");
  return r;
}

export async function cancelAccountOrderAction(orderId: string, reason: string): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await cancelOrder(user, String(orderId), String(reason ?? ""));
  if (r.ok) revalidatePath("/admin/accounts", "layout");
  return r;
}

export async function recordPaymentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGNED_OUT.error };
  const accountId = str(fd, "accountId");
  const r = await recordPayment(user, {
    idempotencyKey: str(fd, "idempotencyKey"),
    accountId,
    orderId: str(fd, "orderId"),
    amount: str(fd, "amount").replace(/,/g, ""),
    method: str(fd, "method"),
    paidOn: str(fd, "paidOn"),
    reference: str(fd, "reference"),
    notes: str(fd, "notes"),
  });
  if (!r.ok) return { error: r.error, fieldErrors: r.fieldErrors };
  revalidatePath("/admin/accounts", "layout");
  redirect(`/admin/accounts/${accountId}?tab=payments&paid=${r.id}`);
}

export async function voidPaymentAction(paymentId: string, reason: string): Promise<Result> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await voidPayment(user, String(paymentId), String(reason ?? ""));
  if (r.ok) revalidatePath("/admin/accounts", "layout");
  return r;
}

type ConfirmResult = { ok: boolean; error?: string; message?: string; redirectTo?: string };

export async function setAccountStatusAction(id: string, status: AccountStatus): Promise<ConfirmResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  if (!["active", "inactive", "archived"].includes(status)) return { ok: false, error: "Unknown status." };
  const r = await setAccountStatus(user, id, status);
  if (!r.ok) return r;
  revalidatePath("/admin/accounts");
  revalidatePath(`/admin/accounts/${id}`);
  return { ok: true, message: status === "active" ? "Account is active again." : status === "archived" ? "Account archived. Its orders, payments and ledger are kept." : "Account deactivated." };
}

export async function deleteAccountAction(id: string): Promise<ConfirmResult> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const r = await deleteAccount(user, id);
  if (!r.ok) return r;
  revalidatePath("/admin/accounts");
  return { ok: true, redirectTo: "/admin/accounts?deleted=1" };
}
