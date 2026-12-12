// What's held, put together for the Metals tab: by metal, then by product, each product with the lots
// it's made of. Costs only: melt value and gains need live prices, which come later. Pure.

import { Disposal, Holding, Lot, METALS, Metal, holdings, meltValue, realised, sameProduct } from "./metals";

export interface ProductLine {
  metal: Metal;
  /** As the first lot (oldest) names it; lots whose names differ only in capitals are one product. */
  product: string;
  /** Items held. */
  quantity: number;
  /** Troy ounces of pure metal held. */
  ozt: number;
  /** Pence: what the items held cost, all in. */
  cost: number;
  /** Pence per troy ounce of pure metal; null when there's no metal to divide by. */
  perOzt: number | null;
  /**
   * The premium paid over the metal's worth on the day, as a fraction (0.08 = 8%), for the lots held that
   * have the day's spot price; null when none of them does. Weighted by what each cost.
   */
  premium: number | null;
  /** How many of the held lots the premium is from, so "8% (2 of 3 lots)" can say so. */
  premiumFrom: number;
  /** The held lots, oldest first. */
  lots: Holding[];
}

export interface MetalGroup {
  metal: Metal;
  quantity: number;
  ozt: number;
  cost: number;
  lines: ProductLine[];
}

export type SortKey = "product" | "quantity" | "ozt" | "perOzt" | "cost" | "premium";
export const SORTS: [SortKey, string][] = [["product", "Product"], ["quantity", "Qty"], ["ozt", "Fine weight"], ["perOzt", "Avg cost/ozt"], ["cost", "Cost basis"], ["premium", "Premium paid"]];

function line(metal: Metal, held: Holding[]): ProductLine {
  const lots = [...held].sort((a, b) => a.lot.date.localeCompare(b.lot.date) || a.lot.id.localeCompare(b.lot.id));
  const quantity = lots.reduce((s, h) => s + h.left, 0);
  const ozt = lots.reduce((s, h) => s + h.ozt, 0);
  const cost = lots.reduce((s, h) => s + h.cost, 0);
  // Only the lots with a spot price on the day: the others can't say what their metal was worth then.
  const priced = lots.filter((h) => h.lot.spotAtPurchase !== null);
  const pCost = priced.reduce((s, h) => s + h.cost, 0);
  const pMelt = priced.reduce((s, h) => s + meltValue(h.ozt, h.lot.spotAtPurchase!), 0);
  return { metal, product: lots[0].lot.product, quantity, ozt, cost, perOzt: ozt > 0 ? Math.round(cost / ozt) : null, premium: pMelt > 0 ? (pCost - pMelt) / pMelt : null, premiumFrom: priced.length, lots };
}

const value = (l: ProductLine, k: SortKey): number | string => (k === "product" ? l.product.toLowerCase() : (l[k] ?? -Infinity));

/** Sorts products: names A–Z, numbers biggest first. Ties go by name. Ones without a figure go last. */
export function sortLines(lines: ProductLine[], k: SortKey): ProductLine[] {
  return [...lines].sort((a, b) => {
    const x = value(a, k);
    const y = value(b, k);
    const by = typeof x === "string" || typeof y === "string" ? String(x).localeCompare(String(y)) : y - x;
    return by || a.product.toLowerCase().localeCompare(b.product.toLowerCase());
  });
}

/** What's held on a day (today when not given), by metal in the usual order, then product. */
export function holdingGroups(lots: Lot[], disposals: Disposal[], on?: string, sort: SortKey = "product"): MetalGroup[] {
  const held = holdings(lots, disposals, on);
  const out: MetalGroup[] = [];
  for (const metal of METALS) {
    const mine = held.filter((h) => h.lot.metal === metal);
    if (!mine.length) continue;
    const products: Holding[][] = [];
    for (const h of mine) {
      const at = products.find((p) => sameProduct(p[0].lot.product, h.lot.product));
      if (at) at.push(h);
      else products.push([h]);
    }
    const lines = sortLines(products.map((p) => line(metal, p)), sort);
    out.push({ metal, quantity: lines.reduce((s, l) => s + l.quantity, 0), ozt: lines.reduce((s, l) => s + l.ozt, 0), cost: lines.reduce((s, l) => s + l.cost, 0), lines });
  }
  return out;
}

/** The figures across the top: cost of what's held, and gains or losses on what's been sold, ever. */
export function metalTotals(lots: Lot[], disposals: Disposal[], on?: string): { cost: number; items: number; realised: number; sales: number } {
  const held = holdings(lots, disposals, on);
  const r = realised(lots, disposals);
  return { cost: held.reduce((s, h) => s + h.cost, 0), items: held.reduce((s, h) => s + h.left, 0), realised: r.reduce((s, x) => s + x.gain, 0), sales: new Set(r.map((x) => x.disposal.sale)).size };
}
