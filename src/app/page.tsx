import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/guard";

export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/account/password");
  if (user.role === "AUDITOR") redirect("/admin");
  redirect(user.branch ? "/pos" : "/branch");
}
