import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/guard";
import { can } from "@/lib/permissions";
import { PageHeader } from "@/components/ui";
import { getMenuAdmin } from "@/features/menu/queries";
import { MenuManager } from "@/features/menu/components/menu-manager";

export const metadata: Metadata = { title: "Menu management" };

export default async function MenuPage() {
  const user = await requirePermission("menu.manage");
  const data = await getMenuAdmin();
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader
        title="Menu management"
        description="The Daily Menu is what cashiers and order takers see first on the POS, section by section. Removing an item only takes it off the menu: the product, its stock and its sales stay. Changes reach every till within a minute."
      />
      <MenuManager data={data} canEditPrice={can(user, "product.manage")} />
    </div>
  );
}
