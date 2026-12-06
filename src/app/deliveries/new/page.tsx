import { redirect } from "next/navigation";

// Rendered per request: a prerendered redirect could send a doubled Location header on the first hit after a build.
export const dynamic = "force-dynamic";

/** Delivery orders now start on the billing screen ("Deliver order" after adding the items). */
export default function NewDeliveryPage() {
  redirect("/pos");
}
