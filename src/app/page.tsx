import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/guard";
import { homePath } from "@/lib/permissions";

/** Each role starts at its own screen: admin/manager/auditor dashboard, cashier/order taker till. */
export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/account/password");
  redirect(homePath(user, !!user.branch));
}
