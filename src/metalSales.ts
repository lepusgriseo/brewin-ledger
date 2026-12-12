// Sales of metal, worked out before and after they're saved: what each lot gives up, its share of what
// was received, and the gain or loss on it, exempt from Capital Gains Tax or not. Records only: nothing
// here works out tax owed. Pure.

import { Disposal, Lot, costOfItems, leftOf, realised, sameProduct } from "./metals";
import { taxYear } from "./isa";

/**
 * A total shared out by quantity, to the penny: running totals are rounded, so the parts always add up
 * to the whole. 1000 over 1, 1, 1 is 333, 334, 333.
 */
export function shareOut(total: number, quantities: number[]): number[] {
  const all = quantities.reduce((s, q) => s + q, 0);
  if (all <= 0) return quantities.map(() => 0);
  let before = 0;
  let sum = 0;
  return quantities.map((q) => {
    sum += q;
    const upTo = Math.round((total * sum) / all);
    const part = upTo - before;
    before = upTo;
    return part;
  });
}

/** A lot that can be sold from on a day: bought by then, with items left (not counting the sale being changed). */
export interface Source {
  lot: Lot;
  left: number;
}
export function sourcesFor(lots: Lot[], disposals: Disposal[], product: string, date: string): Source[] {
  return lots
    .filter((l) => sameProduct(l.product, product) && l.date <= date)
    .map((lot) => ({ lot, left: leftOf(lot, disposals) }))
    .filter((s) => s.left > 0)
    .sort((a, b) => a.lot.date.localeCompare(b.lot.date) || a.lot.id.localeCompare(b.lot.id));
}

/** The products that can be sold on a day, with how many of each are held, A–Z. */
export function sellable(lots: Lot[], disposals: Disposal[], date: string): { product: string; quantity: number }[] {
  const out: { product: string; quantity: number }[] = [];
  for (const lot of [...lots].sort((a, b) => a.date.localeCompare(b.date))) {
    if (lot.date > date) continue;
    const left = leftOf(lot, disposals);
    if (left <= 0) continue;
    const at = out.find((p) => sameProduct(p.product, lot.product));
    if (at) at.quantity += left;
    else out.push({ product: lot.product, quantity: left });
  }
  return out.sort((a, b) => a.product.toLowerCase().localeCompare(b.product.toLowerCase()));
}

export interface PartPreview {
  lot: Lot;
  quantity: number;
  proceeds: number;
  fees: number;
  cost: number;
  gain: number;
  exempt: boolean;
}
export interface SalePreview {
  parts: PartPreview[];
  gain: number;
  /** The gain or loss on the parts that aren't exempt from Capital Gains Tax. */
  chargeable: number;
}

/**
 * What a sale would give: each part's share of what was received and of the fees (by quantity), its cost
 * (the next items of its lot, after those already sold) and the gain or loss. Parts of 0 are left out.
 */
export function previewSale(draws: { lot: Lot; quantity: number }[], received: number, fees: number, disposals: Disposal[]): SalePreview {
  const take = draws.filter((d) => d.quantity > 0);
  const proceeds = shareOut(received, take.map((d) => d.quantity));
  const feeParts = shareOut(fees, take.map((d) => d.quantity));
  const parts = take.map((d, i) => {
    const sold = d.lot.quantity - leftOf(d.lot, disposals);
    const cost = costOfItems(d.lot, sold, sold + d.quantity);
    return { lot: d.lot, quantity: d.quantity, proceeds: proceeds[i], fees: feeParts[i], cost, gain: proceeds[i] - cost, exempt: d.lot.cgtExempt };
  });
  return { parts, gain: parts.reduce((s, p) => s + p.gain, 0), chargeable: parts.filter((p) => !p.exempt).reduce((s, p) => s + p.gain, 0) };
}

/** A saved sale: its parts put back together. */
export interface Sale {
  sale: string;
  date: string;
  buyer: string;
  notes: string;
  payment: string | null;
  product: string;
  quantity: number;
  received: number;
  fees: number;
  gain: number;
  chargeable: number;
  parts: { disposal: Disposal; lot: Lot; cost: number; gain: number; exempt: boolean }[];
}

/** Every sale, newest first. Parts whose lot is missing are left out (and reported as problems elsewhere). */
export function salesOf(lots: Lot[], disposals: Disposal[]): Sale[] {
  const byId = new Map<string, Sale>();
  for (const r of realised(lots, disposals)) {
    const d = r.disposal;
    let s = byId.get(d.sale);
    if (!s) {
      s = { sale: d.sale, date: d.date, buyer: d.buyer, notes: d.notes, payment: d.payment, product: r.lot.product, quantity: 0, received: 0, fees: 0, gain: 0, chargeable: 0, parts: [] };
      byId.set(d.sale, s);
    }
    s.quantity += d.quantity;
    s.received += d.proceedsTotal;
    s.fees += d.fees;
    s.gain += r.gain;
    if (!r.cgtExempt) s.chargeable += r.gain;
    s.parts.push({ disposal: d, lot: r.lot, cost: r.cost, gain: r.gain, exempt: r.cgtExempt });
  }
  for (const s of byId.values()) s.parts.sort((a, b) => a.lot.date.localeCompare(b.lot.date) || a.disposal.id.localeCompare(b.disposal.id));
  return [...byId.values()].sort((a, b) => b.date.localeCompare(a.date) || b.sale.localeCompare(a.sale));
}

/** The gains and losses on sales in the UK tax year a day falls in, as a record: not the tax owed. */
export function taxYearGains(sales: Sale[], on: string): { label: string; chargeable: number; exempt: number; sales: number } {
  const y = taxYear(on);
  const mine = sales.filter((s) => s.date >= y.from && s.date <= y.to);
  return { label: y.label, chargeable: mine.reduce((s, x) => s + x.chargeable, 0), exempt: mine.reduce((s, x) => s + x.gain - x.chargeable, 0), sales: mine.length };
}
