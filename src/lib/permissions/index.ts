/**
 * Central, pure permission rules. Every server action and route handler checks these on the
 * server; hiding a button in the UI is never the protection.
 */
export type Role = "SUPER_ADMIN" | "BRANCH_MANAGER" | "CASHIER" | "AUDITOR";

export type Permission =
  | "pos.sell" // create sales and take payments (scoped to branch)
  | "sales.view" // scoped: cashier sees own sales, manager/auditor their branches
  | "sales.void" // scoped
  | "sales.refund" // scoped
  | "sales.edit" // admin only: correct invoices and delivery orders
  | "data.manage" // admin only: backups and deleting old records
  | "discount.apply" // cashier-level discount up to the configured limit
  | "discount.override" // any discount
  | "receipt.reprint" // scoped
  | "product.manage"
  | "category.manage"
  | "branchPrice.edit" // scoped
  | "branch.manage" // create/edit branches (all)
  | "user.manage" // super admin: all users; manager: cashiers of own branches
  | "shift.manage" // scoped: view/close others' shifts
  | "printer.manage" // scoped
  | "reports.view" // scoped
  | "settings.manage"
  | "audit.view"
  | "admin.view"
  | "delivery.create" // scoped: take delivery orders
  | "delivery.view" // scoped
  | "delivery.update" // scoped: status, rider, payment status, slip printing
  | "branch.location" // scoped: shop pickup location for riders
  | "stock.view" // scoped: branch stock, movements and stock reports
  | "stock.transfer" // assign stock to branches (admin)
  | "stock.adjust"; // manual stock corrections and low-stock levels (admin)

const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  SUPER_ADMIN: new Set<Permission>([
    "pos.sell",
    "sales.view",
    "sales.void",
    "sales.refund",
    "sales.edit",
    "data.manage",
    "discount.apply",
    "discount.override",
    "receipt.reprint",
    "product.manage",
    "category.manage",
    "branchPrice.edit",
    "branch.manage",
    "user.manage",
    "shift.manage",
    "printer.manage",
    "reports.view",
    "settings.manage",
    "audit.view",
    "admin.view",
    "delivery.create",
    "delivery.view",
    "delivery.update",
    "branch.location",
    "stock.view",
    "stock.transfer",
    "stock.adjust",
  ]),
  BRANCH_MANAGER: new Set<Permission>([
    "pos.sell",
    "sales.view",
    "sales.void",
    "sales.refund",
    "discount.apply",
    "discount.override",
    "receipt.reprint",
    "branchPrice.edit",
    "user.manage",
    "shift.manage",
    "printer.manage",
    "reports.view",
    "admin.view",
    "delivery.create",
    "delivery.view",
    "delivery.update",
    "branch.location",
    "stock.view",
  ]),
  CASHIER: new Set<Permission>(["pos.sell", "sales.view", "discount.apply", "receipt.reprint", "delivery.create", "delivery.view", "delivery.update", "stock.view"]),
  AUDITOR: new Set<Permission>(["sales.view", "reports.view", "audit.view", "admin.view", "delivery.view", "stock.view"]),
};

/** Permissions limited to the user's assigned branches (unless Super Admin). */
const BRANCH_SCOPED = new Set<Permission>([
  "pos.sell",
  "sales.view",
  "sales.void",
  "sales.refund",
  "receipt.reprint",
  "branchPrice.edit",
  "shift.manage",
  "printer.manage",
  "reports.view",
  "user.manage",
  "delivery.create",
  "delivery.view",
  "delivery.update",
  "branch.location",
  "stock.view",
]);

export type Actor = { id: string; role: Role; branchIds: string[] };

export function can(actor: Actor, permission: Permission, scope?: { branchId?: string | null }): boolean {
  if (!ROLE_PERMISSIONS[actor.role]?.has(permission)) return false;
  if (actor.role === "SUPER_ADMIN") return true;
  if (BRANCH_SCOPED.has(permission) && scope && "branchId" in scope) {
    return !!scope.branchId && actor.branchIds.includes(scope.branchId);
  }
  return true;
}

export class ForbiddenError extends Error {
  constructor() {
    super("FORBIDDEN");
  }
}

export function assertCan(actor: Actor, permission: Permission, scope?: { branchId?: string | null }) {
  if (!can(actor, permission, scope)) throw new ForbiddenError();
}

/** Branches whose data the actor may read: null = all (Super Admin). */
export function branchFilter(actor: Actor): string[] | null {
  return actor.role === "SUPER_ADMIN" ? null : actor.branchIds;
}

/** Roles a user may create/edit. Managers only manage cashiers. */
export function manageableRoles(actor: Actor): Role[] {
  if (actor.role === "SUPER_ADMIN") return ["SUPER_ADMIN", "BRANCH_MANAGER", "CASHIER", "AUDITOR"];
  if (actor.role === "BRANCH_MANAGER") return ["CASHIER"];
  return [];
}

export const ROLE_LABEL: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  BRANCH_MANAGER: "Branch Manager",
  CASHIER: "Cashier",
  AUDITOR: "Auditor / Accountant",
};
