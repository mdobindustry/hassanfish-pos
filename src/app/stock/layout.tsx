import { requireTill } from "@/lib/auth/guard";
import { TillHeader } from "@/components/layout/till-header";

export default async function StockLayout({ children }: LayoutProps<"/stock">) {
  const user = await requireTill();
  return (
    <div className="tabbar-pad min-h-dvh bg-offwhite lg:pb-0 print:p-0">
      <div className="print:hidden">
        <TillHeader user={user} current="stock" />
      </div>
      <main className="mx-auto max-w-6xl px-4 py-5">{children}</main>
    </div>
  );
}
