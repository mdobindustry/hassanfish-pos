import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/guard";
import { AuthShell } from "@/components/layout/auth-shell";
import { PasswordForm } from "./password-form";

export const metadata: Metadata = { title: "Change password" };

export default async function PasswordPage() {
  const user = await requireUser({ allowPasswordChange: true });
  return (
    <AuthShell
      title="Change password"
      subtitle={user.mustChangePassword ? "Your manager set a temporary password. Choose your own before you continue." : "Other devices signed in with this account will be signed out."}
    >
      <PasswordForm />
    </AuthShell>
  );
}
