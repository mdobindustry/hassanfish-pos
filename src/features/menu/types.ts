/** Daily Menu as sent to the till (inside /api/pos/catalog; cached on the device for offline use). */
export type TillMenuSection = {
  id: string;
  name: string;
  nameUr: string | null;
};
/** One card on the menu; `key` is the TillItem key (productId or productId:variantId). */
export type TillMenuEntry = {
  key: string;
  sectionId: string;
  label: string | null;
};
export type TillMenu = {
  sections: TillMenuSection[];
  /** Enabled items in display order (section order, then item order). */
  entries: TillMenuEntry[];
  /** Keys marked "not available today" for `day`; they cannot be sold that day. */
  soldOut: string[];
  /** Pakistan date (YYYY-MM-DD) the menu was read on. */
  day: string;
};

export const menuKey = (productId: string, variantId: string | null | undefined) => (variantId ? `${productId}:${variantId}` : productId);
