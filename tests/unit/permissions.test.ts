import { describe, expect, it } from "vitest";
import { can, manageableRoles, type Actor } from "@/lib/permissions";
import { canManageUser, grantablePermissions, permissionChanges } from "@/features/users/rules";
import { homePath } from "@/lib/permissions";

const admin: Actor = { id: "a", role: "SUPER_ADMIN", branchIds: ["lhr", "fsd"] };
const manager: Actor = { id: "m", role: "BRANCH_MANAGER", branchIds: ["lhr"] };
const cashier: Actor = { id: "c", role: "CASHIER", branchIds: ["lhr"] };
const auditor: Actor = { id: "x", role: "AUDITOR", branchIds: [] };

describe("permissions", () => {
  it("cashiers sell only in assigned branches and cannot manage anything", () => {
    expect(can(cashier, "pos.sell", { branchId: "lhr" })).toBe(true);
    expect(can(cashier, "pos.sell", { branchId: "fsd" })).toBe(false);
    expect(can(cashier, "pos.sell", { branchId: null })).toBe(false);
    for (const p of ["sales.void", "sales.refund", "product.manage", "user.manage", "settings.manage", "admin.view", "discount.override"] as const) expect(can(cashier, p)).toBe(false);
  });
  it("managers are limited to their branches", () => {
    expect(can(manager, "sales.void", { branchId: "lhr" })).toBe(true);
    expect(can(manager, "sales.void", { branchId: "fsd" })).toBe(false);
    expect(can(manager, "branch.manage")).toBe(false);
    expect(can(manager, "settings.manage")).toBe(false);
  });
  it("auditors only read", () => {
    expect(can(auditor, "reports.view")).toBe(true);
    expect(can(auditor, "pos.sell", { branchId: "lhr" })).toBe(false);
    expect(can(auditor, "sales.void", { branchId: "lhr" })).toBe(false);
  });
  it("super admin can do everything everywhere", () => {
    expect(can(admin, "sales.void", { branchId: "anything" })).toBe(true);
  });
  it("who may manage whom", () => {
    expect(manageableRoles(manager)).toEqual(["CASHIER", "ORDER_TAKER"]);
    expect(manageableRoles(cashier)).toEqual([]);
    expect(canManageUser(manager, { role: "CASHIER", branchIds: ["lhr"] })).toBe(true);
    expect(canManageUser(manager, { role: "CASHIER", branchIds: ["fsd"] })).toBe(false);
    expect(canManageUser(manager, { role: "BRANCH_MANAGER", branchIds: ["lhr"] })).toBe(false);
    expect(canManageUser(admin, { role: "SUPER_ADMIN", branchIds: [] })).toBe(true);
  });

  it("order takers complete the whole order on one screen (bill, delivery, print) but get no admin, money-out or accounts", () => {
    const taker: Actor = { id: "t", role: "ORDER_TAKER", branchIds: ["lhr"] };
    expect(can(taker, "order.take", { branchId: "lhr" })).toBe(true);
    expect(can(taker, "order.take", { branchId: "fsd" })).toBe(false);
    for (const p of ["pos.sell", "delivery.create", "delivery.view", "receipt.reprint", "sales.view"] as const) expect(can(taker, p, { branchId: "lhr" })).toBe(true);
    expect(can(taker, "pos.sell", { branchId: "fsd" })).toBe(false);
    for (const p of ["sales.void", "sales.refund", "discount.apply", "delivery.update", "admin.view", "accounts.view", "accounts.order", "accounts.payment"] as const) expect(can(taker, p, { branchId: "lhr" })).toBe(false);
    // Ticket-only mode (orders go to a cashier) is still available by revoking billing for a user
    expect(can({ ...taker, revokes: ["pos.sell"] }, "pos.sell", { branchId: "lhr" })).toBe(false);
    expect(homePath(taker, true)).toBe("/pos");
    expect(homePath(cashier, true)).toBe("/pos");
    expect(homePath(cashier, false)).toBe("/branch");
    expect(homePath(manager, true)).toBe("/pos"); // unchanged: managers start at the till
    expect(homePath(auditor, true)).toBe("/admin");
    expect(homePath({ ...manager, revokes: ["pos.sell", "order.take"] }, true)).toBe("/admin");
  });
  it("per-user grants and revokes change what a role may do (Super Admin is never limited)", () => {
    const c2: Actor = { ...cashier, grants: ["reports.view", "accounts.view"], revokes: ["discount.apply"] };
    expect(can(cashier, "reports.view")).toBe(false);
    expect(can(c2, "reports.view")).toBe(true);
    expect(can(c2, "accounts.view")).toBe(true);
    expect(can(c2, "discount.apply")).toBe(false);
    expect(can(c2, "pos.sell", { branchId: "fsd" })).toBe(false); // branch scope still applies
    const t2: Actor = { id: "t", role: "ORDER_TAKER", branchIds: ["lhr"], grants: ["discount.apply"] };
    expect(can(t2, "discount.apply", { branchId: "lhr" })).toBe(true);
    // A permission that is not adjustable cannot be granted per user
    expect(can({ ...cashier, grants: ["user.manage", "settings.manage"] }, "user.manage")).toBe(false);
    expect(can({ ...admin, revokes: ["pos.sell"] }, "pos.sell", { branchId: "lhr" })).toBe(true);
  });
  it("permission changes are stored relative to the role, and a manager cannot grant what they lack", () => {
    const r = permissionChanges(admin, "CASHIER", ["pos.sell", "receipt.reprint", "delivery.create", "delivery.view", "delivery.update", "stock.view", "sales.view", "reports.view"], null);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.grants).toEqual(["reports.view"]);
      expect(r.revokes).toEqual(["discount.apply"]);
    }
    expect(grantablePermissions(manager)).not.toContain("accounts.manage");
    const m = permissionChanges(manager, "CASHIER", ["accounts.manage"], null);
    if (m.ok) expect(m.grants).not.toContain("accounts.manage");
    expect(permissionChanges(admin, "CASHIER", ["user.manage"], null).ok).toBe(false);
  });
});
