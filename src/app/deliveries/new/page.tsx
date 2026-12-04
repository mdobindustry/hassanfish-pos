import { redirect } from "next/navigation";

/** Delivery orders now start on the billing screen ("Deliver order" after adding the items). */
export default function NewDeliveryPage() {
  redirect("/pos");
}
