// What you own, read from Brewin Inventory when it's on: what was paid for everything not sold or gone.
// Shown on one line, and not added to net worth: it's what things cost, not what they'd fetch. Pure.

export interface OwnedItem {
  quantity: number;
  price: number | null;
  soldDate: string | null;
  soldPrice: number | null;
  active: boolean | null;
}
export interface Owned {
  items: number;
  /** What was paid for the ones with a price, in pence (Inventory keeps pounds). */
  paid: number;
  unpriced: number;
}
export function ownedValue(items: OwnedItem[]): Owned {
  const out: Owned = { items: 0, paid: 0, unpriced: 0 };
  for (const i of items) {
    if (i.soldDate || i.soldPrice !== null || i.active === false) continue;
    out.items++;
    if (i.price === null) out.unpriced++;
    else out.paid += Math.round(i.price * 100) * Math.max(1, i.quantity);
  }
  return out;
}

/** Brewin Inventory's items, when it's on; null when it isn't. */
export function inventoryItems(plugins: unknown): OwnedItem[] | null {
  const inv = (plugins as { plugins?: Record<string, { store?: { items?: () => unknown } }> } | undefined)?.plugins?.["brewin-inventory"];
  const items = inv?.store?.items?.();
  if (!Array.isArray(items)) return null;
  return items
    .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
    .map((i) => ({
      quantity: typeof i.quantity === "number" ? i.quantity : 1,
      price: typeof i.price === "number" ? i.price : null,
      soldDate: typeof i.soldDate === "string" ? i.soldDate : null,
      soldPrice: typeof i.soldPrice === "number" ? i.soldPrice : null,
      active: typeof i.active === "boolean" ? i.active : null,
    }));
}
