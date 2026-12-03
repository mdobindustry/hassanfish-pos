import { describe, expect, it } from "vitest";
import { can, manageableRoles, type Actor } from "@/lib/permissions";
import { canManageUser } from "@/features/users/rules";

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
    expect(manageableRoles(manager)).toEqual(["CASHIER"]);
    expect(manageableRoles(cashier)).toEqual([]);
    expect(canManageUser(manager, { role: "CASHIER", branchIds: ["lhr"] })).toBe(true);
    expect(canManageUser(manager, { role: "CASHIER", branchIds: ["fsd"] })).toBe(false);
    expect(canManageUser(manager, { role: "BRANCH_MANAGER", branchIds: ["lhr"] })).toBe(false);
    expect(canManageUser(admin, { role: "SUPER_ADMIN", branchIds: [] })).toBe(true);
  });
});
