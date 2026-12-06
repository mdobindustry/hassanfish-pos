import { Badge } from "@/components/ui";

const DAY = 86_400_000;

/** Active · Inactive (no sign-in for 30 days) · Deactivated · Deleted · Locked. */
export function userStatus(u: { active: boolean; deletedAt: Date | null; lastLoginAt: Date | null; createdAt?: Date; locked?: boolean }, now = Date.now()) {
  if (u.deletedAt) return "Deleted" as const;
  if (!u.active) return "Deactivated" as const;
  if (u.locked) return "Locked" as const;
  // Inactive = no sign-in for 30 days (a new user who has not signed in yet counts from the day they were added).
  const since = u.lastLoginAt ?? u.createdAt ?? null;
  if (!since || now - since.getTime() > 30 * DAY) return "Inactive" as const;
  return "Active" as const;
}

export function UserStatus(props: { active: boolean; deletedAt: Date | null; lastLoginAt: Date | null; createdAt?: Date; locked?: boolean }) {
  const s = userStatus(props);
  const tone = s === "Active" ? "green" : s === "Inactive" ? "amber" : s === "Locked" || s === "Deleted" ? "red" : "gray";
  return (
    <span title={s === "Inactive" ? "Active account, but no sign-in for 30 days (or never)" : undefined} data-testid="user-status">
      <Badge tone={tone}>{s}</Badge>
    </span>
  );
}
