/**
 * Central, pure permission rules. Every server action and route handler checks these on the
 * server; hiding a button in the UI is never the protection.
 */
export type Role = "SUPER_ADMIN" | "BRANCH_MANAGER" | "CASHIER" | "AUDITOR" | "ORDER_TAKER";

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
  | "stock.adjust" // manual stock corrections and low-stock levels (admin)
  | "order.take" // scoped: take orders and send them to the cashier (order tickets)
  | "accounts.view" // hotel / restaurant accounts, ledgers and account reports
  | "accounts.manage" // add/edit accounts; correct or cancel their orders; void payments
  | "accounts.order" // scoped (stock branch): enter hotel / restaurant orders
  | "accounts.payment" // record payments received from hotel / restaurant accounts
  | "purchase.view" // bulk purchases, raw stock and purchase reports
  | "purchase.manage" // record / edit / return bulk purchases and issue raw stock
  | "menu.manage"; // Daily Menu: add/remove/arrange quick-menu products, mark not available today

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
    "order.take",
    "accounts.view",
    "accounts.manage",
    "accounts.order",
    "accounts.payment",
    "purchase.view",
    "purchase.manage",
    "menu.manage",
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
    "order.take",
    "accounts.view",
    "accounts.order",
    "accounts.payment",
    "menu.manage",
  ]),
  CASHIER: new Set<Permission>(["pos.sell", "sales.view", "discount.apply", "receipt.reprint", "delivery.create", "delivery.view", "delivery.update", "stock.view"]),
  AUDITOR: new Set<Permission>(["sales.view", "reports.view", "audit.view", "admin.view", "delivery.view", "stock.view", "accounts.view", "purchase.view"]),
  // One-screen workflow: the order taker takes the order, records the payment and prints the bill / rider slip
  // themselves. Revoke "Billing & payments" (pos.sell) for a user who should only send orders to a cashier.
  ORDER_TAKER: new Set<Permission>(["order.take", "pos.sell", "sales.view", "receipt.reprint", "delivery.create", "delivery.view"]),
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
  "order.take",
  "accounts.order",
]);

/**
 * Permissions the admin may switch on or off for one user (on top of the role). Everything else
 * (users, settings, products, data, invoice editing…) stays tied to the role.
 */
export const ADJUSTABLE: readonly { perm: Permission; label: string; hint: string }[] = [
  { perm: "pos.sell", label: "Billing & payments", hint: "Print bills, take payments, deliver orders at the till" },
  { perm: "order.take", label: "Take orders", hint: "Without billing: orders go to a cashier (order tickets)" },
  { perm: "discount.apply", label: "Give discounts", hint: "Up to the limit in Settings" },
  { perm: "receipt.reprint", label: "Reprint bills", hint: "" },
  { perm: "sales.view", label: "See bills", hint: "Cashiers: own bills only" },
  { perm: "sales.void", label: "Cancel invoices", hint: "Stock goes back" },
  { perm: "sales.refund", label: "Returns / refunds", hint: "" },
  { perm: "delivery.create", label: "Create delivery orders", hint: "Courier / rider orders with slip" },
  { perm: "delivery.view", label: "See delivery orders", hint: "" },
  { perm: "delivery.update", label: "Update delivery orders", hint: "Status, rider, payment" },
  { perm: "stock.view", label: "See branch stock", hint: "" },
  { perm: "reports.view", label: "Reports", hint: "Branch reports and analytics" },
  { perm: "admin.view", label: "Admin panel", hint: "Needed for any admin screen" },
  { perm: "accounts.view", label: "Hotel accounts: view", hint: "Ledgers, balances, statements" },
  { perm: "accounts.order", label: "Hotel accounts: enter orders", hint: "Deducts stock from the branch" },
  { perm: "accounts.payment", label: "Hotel accounts: record payments", hint: "" },
  { perm: "accounts.manage", label: "Hotel accounts: manage", hint: "Add/edit accounts, correct or cancel orders, void payments" },
  { perm: "purchase.view", label: "Bulk purchases: view", hint: "Raw stock, purchase history and reports" },
  { perm: "purchase.manage", label: "Bulk purchases: manage", hint: "Record, edit and return purchases; issue raw stock" },
  { perm: "menu.manage", label: "Daily menu: manage", hint: "Add/remove quick-menu products, mark sold out for today" },
];
const ADJUSTABLE_SET = new Set<Permission>(ADJUSTABLE.map((a) => a.perm));

/** The role's permissions plus the user's grants, minus the user's revocations (Super Admin: always everything). */
export function rolePermissions(role: Role): ReadonlySet<Permission> {
  return ROLE_PERMISSIONS[role] ?? new Set();
}

export type Actor = {
  id: string;
  role: Role;
  branchIds: string[];
  /** Per-user changes set by the admin (only ADJUSTABLE permissions count). */
  grants?: readonly string[];
  revokes?: readonly string[];
};

function has(actor: Actor, permission: Permission) {
  if (actor.role === "SUPER_ADMIN") return ROLE_PERMISSIONS.SUPER_ADMIN.has(permission);
  if (ADJUSTABLE_SET.has(permission)) {
    if (actor.revokes?.includes(permission)) return false;
    if (actor.grants?.includes(permission)) return true;
  }
  return !!ROLE_PERMISSIONS[actor.role]?.has(permission);
}

export function can(actor: Actor, permission: Permission, scope?: { branchId?: string | null }): boolean {
  if (!has(actor, permission)) return false;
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
  if (actor.role === "SUPER_ADMIN") return ["SUPER_ADMIN", "BRANCH_MANAGER", "CASHIER", "ORDER_TAKER", "AUDITOR"];
  if (actor.role === "BRANCH_MANAGER") return ["CASHIER", "ORDER_TAKER"];
  return [];
}

export const ROLE_LABEL: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  BRANCH_MANAGER: "Branch Manager",
  CASHIER: "Cashier",
  AUDITOR: "Auditor / Accountant",
  ORDER_TAKER: "Order Taker",
};

/** Where each role starts after signing in. */
export function homePath(actor: Actor, hasBranch: boolean): string {
  // Auditors (and anyone who can neither sell nor take orders) work in the dashboard; everyone else
  // starts at the till, after choosing a branch. Cashiers and order takers never land on the admin.
  const tillUser = has(actor, "pos.sell") || has(actor, "order.take");
  if (actor.role === "AUDITOR" || (!tillUser && has(actor, "admin.view"))) return "/admin";
  return hasBranch ? "/pos" : "/branch";
}
