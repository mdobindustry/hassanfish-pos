import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { getSettings } from "@/features/settings/queries";
import { PageHeader } from "@/components/ui";
import { SettingsForm } from "@/features/settings/components/settings-form";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  await requirePermission("settings.manage");
  return (
    <div className="max-w-4xl">
      <PageHeader title="Settings" description="Applies to every branch. Branch address and phone are edited on each branch." />
      <SettingsForm values={await getSettings()} />
    </div>
  );
}
