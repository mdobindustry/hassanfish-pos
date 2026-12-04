import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/guard";
import { AuthShell } from "@/components/layout/auth-shell";
import { LoginForm } from "./login-form";
import { InstallApp } from "@/components/pwa/install-app";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");
  return (
    <AuthShell title="Sign in" subtitle="Staff only. Ask your manager if you do not have an account.">
      <LoginForm />
      <div className="mt-4 text-center">
        <InstallApp className="text-sm font-semibold text-navy-900 underline" />
        <p className="mt-2">
          <Link href="/download" className="text-sm font-semibold text-navy-900 underline">Download App (Android / Windows)</Link>
        </p>
      </div>
    </AuthShell>
  );
}
