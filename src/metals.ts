// Precious metals held as lots: one purchase of one product each, never changed by a sale. A sale is
// written as disposals, one per lot it draws from, and what's still held is worked out from those.
// Weights are kept as typed (grams or troy ounces) and converted only for showing and sums. Money is
// whole pence, as everywhere in the Ledger. Pure.

import { isISO } from "./dates";

/**
 * Grams in one troy ounce, the unit precious metals are priced in. Not the ounce used for food
 * (28.349523125 g): mixing the two up undervalues metal by about 9%. Every conversion uses this one.
 */
export const TROY_OUNCE_GRAMS = 31.1034768;

export const METALS = ["gold", "silver", "platinum", "palladium"] as const;
export type Metal = (typeof METALS)[number];
export const FORMS = ["coin", "bar", "round", "scrap", "jewellery"] as const;
export type Form = (typeof FORMS)[number];
export const UNITS = ["g", "ozt"] as const;
export type WeightUnit = (typeof UNITS)[number];

export interface Lot {
  path: string;
  /** Stable: sales point at a lot by this, whatever its note is called. */
  id: string;
  /** When it was bought. */
  date: string;
  metal: Metal;
  form: Form;
  product: string;
  /** Mint year, for coins. */
  year: number | null;
  /** How many items. */
  quantity: number;
  /** Weight of one item, as typed, in `weightUnit`. */
  grossWeight: number;
  weightUnit: WeightUnit;
  /** Share of the weight that is the metal itself, 0 to 1: 0.9999, 0.9167 (22 carat), 0.925 (sterling). */
  fineness: number;
  /** Pence: everything that left your account for it, VAT and delivery included. */
  pricePaidTotal: number;
  /** ISO 4217, such as GBP. */
  currency: string;
  /** Pence of VAT within the price paid: none on investment gold, standard rate on silver. */
  vatPaid: number;
  /** Pence per troy ounce on the day it was bought, if known: the premium is worked out from it. */
  spotAtPurchase: number | null;
  dealer: string;
  orderRef: string;
  serial: string;
  /** Where it is kept. */
  storage: string;
  /** Outside Capital Gains Tax (UK legal tender coins). Recorded, not worked out. */
  cgtExempt: boolean;
  /** True while cgtExempt is a guess from the product name that you haven't confirmed. */
  cgtGuessed: boolean;
  notes: string;
  /** Invoices: file names in the Ledger's Receipts folder. */
  invoices: string[];
  /** The id of the move that paid for it, when the payment is in the Ledger. */
  payment: string | null;
}

export interface Disposal {
  path: string;
  id: string;
  /** Shared by the disposals of one sale that drew from several lots. */
  sale: string;
  date: string;
  /** The lot it draws from. */
  lotId: string;
  /** Items sold from that lot. */
  quantity: number;
  /** Pence received for these items, after the buyer's fees. */
  proceedsTotal: number;
  /** Pence of fees, recorded separately (already taken off the proceeds). */
  fees: number;
  buyer: string;
  notes: string;
  /** The id of the move the money came in by, the same on every part of a sale; null when not logged. */
  payment: string | null;
}

// ── Weights ─────────────────────────────────────────────────────────────────

export const toOzt = (weight: number, unit: WeightUnit): number => (unit === "ozt" ? weight : weight / TROY_OUNCE_GRAMS);
export const toGrams = (weight: number, unit: WeightUnit): number => (unit === "g" ? weight : weight * TROY_OUNCE_GRAMS);

/**
 * Troy ounces of pure metal in `quantity` items: gross weight × fineness × quantity. A 22 carat
 * Sovereign weighs 7.98805 g but holds 7.98805 × 0.9167 = 7.3223 g of gold, which is what's priced.
 */
export const fineOzt = (lot: Pick<Lot, "grossWeight" | "weightUnit" | "fineness">, quantity: number): number => toOzt(lot.grossWeight, lot.weightUnit) * lot.fineness * quantity;

/** Pence that `ozt` of pure metal is worth at a spot price in pence per troy ounce. */
export const meltValue = (ozt: number, spotPerOzt: number): number => Math.round(ozt * spotPerOzt);

/** (paid − melt) / melt: what was paid over the metal's worth, as a fraction. Null without a melt value. */
export const premium = (paid: number, melt: number | null): number | null => (melt && melt > 0 ? (paid - melt) / melt : null);

/** The premium paid on a lot, from the spot price on the day: null when that isn't known. */
export const premiumPaid = (lot: Lot): number | null => (lot.spotAtPurchase === null ? null : premium(lot.pricePaidTotal, meltValue(fineOzt(lot, lot.quantity), lot.spotAtPurchase)));

// ── Cost, holdings and sales ────────────────────────────────────────────────

/**
 * The cost of items `from` up to `to` (counting from 0) of a lot, in pence. Shares are taken from the
 * running total, so the pieces of one lot always add up to exactly what was paid, with no pence lost
 * or made by rounding: three items for £100.00 cost 33.33, 33.34 and 33.33.
 */
export const costOfItems = (lot: Pick<Lot, "pricePaidTotal" | "quantity">, from: number, to: number): number =>
  Math.round((lot.pricePaidTotal * to) / lot.quantity) - Math.round((lot.pricePaidTotal * from) / lot.quantity);

const byDate = <T extends { date: string; id: string }>(list: T[]): T[] => [...list].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

/** A disposal with the cost of the items it took and the gain or loss on them. */
export interface Realised {
  disposal: Disposal;
  lot: Lot;
  cost: number;
  gain: number;
  cgtExempt: boolean;
}

/** Every disposal of a lot, oldest first, with its share of the cost. */
export function realisedFor(lot: Lot, disposals: Disposal[]): Realised[] {
  let sold = 0;
  return byDate(disposals.filter((d) => d.lotId === lot.id)).map((d) => {
    const cost = costOfItems(lot, sold, sold + d.quantity);
    sold += d.quantity;
    return { disposal: d, lot, cost, gain: d.proceedsTotal - cost, cgtExempt: lot.cgtExempt };
  });
}

/** Every disposal, with its cost and gain. Ones whose lot is missing are left out (and reported by `problems`). */
export const realised = (lots: Lot[], disposals: Disposal[]): Realised[] => lots.flatMap((l) => realisedFor(l, disposals));

export interface Holding {
  lot: Lot;
  /** Items still held. */
  left: number;
  /** Pence: what the items still held cost. */
  cost: number;
  /** Troy ounces of pure metal still held. */
  ozt: number;
}

/** What's held of each lot on a day (today when not given): lots bought by then, less what was sold by then. */
export function holdings(lots: Lot[], disposals: Disposal[], on?: string): Holding[] {
  const out: Holding[] = [];
  for (const lot of lots) {
    if (on && lot.date > on) continue;
    const sold = disposals.filter((d) => d.lotId === lot.id && (!on || d.date <= on)).reduce((s, d) => s + d.quantity, 0);
    const left = lot.quantity - sold;
    if (left <= 0) continue;
    out.push({ lot, left, cost: costOfItems(lot, sold, lot.quantity), ozt: fineOzt(lot, left) });
  }
  return out;
}

/** Pence: what the metal held on a day cost. The Metals account's balance until there are live prices. */
export const costHeld = (lots: Lot[], disposals: Disposal[], on: string): number => holdings(lots, disposals, on).reduce((s, h) => s + h.cost, 0);

/** Items of a lot not yet sold. */
export const leftOf = (lot: Lot, disposals: Disposal[]): number => lot.quantity - disposals.filter((d) => d.lotId === lot.id).reduce((s, d) => s + d.quantity, 0);

export const sameProduct = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

export interface Draw {
  lot: Lot;
  quantity: number;
}

/**
 * Which lots a sale of `quantity` items of a product draws from: the oldest first (first in, first out),
 * only lots bought on or before the sale date, each up to what's left of it. `short` is how many items
 * couldn't be found. A starting point only: the sale window lets you change it, because for tax the
 * choice of lot can matter (an exempt coin and a chargeable one of the same product, say).
 */
export function allocate(lots: Lot[], disposals: Disposal[], product: string, quantity: number, date: string): { draws: Draw[]; short: number } {
  let need = quantity;
  const draws: Draw[] = [];
  for (const lot of byDate(lots.filter((l) => sameProduct(l.product, product) && l.date <= date))) {
    if (need <= 0) break;
    const take = Math.min(need, leftOf(lot, disposals));
    if (take <= 0) continue;
    draws.push({ lot, quantity: take });
    need -= take;
  }
  return { draws, short: Math.max(0, need) };
}

/** Whether a lot can be deleted: not while any sale draws from it. */
export const disposalsOf = (lot: Lot, disposals: Disposal[]): Disposal[] => disposals.filter((d) => d.lotId === lot.id);

// ── Capital Gains Tax, recorded not worked out ──────────────────────────────

/**
 * A first guess at whether a product is outside Capital Gains Tax, from its name and form, for you to
 * confirm. UK legal tender coins count as sterling, so they're exempt: Sovereigns, Britannias and the
 * Royal Mint's other ranges. Bars, rounds, scrap, jewellery and other countries' coins are chargeable.
 * Only a coin can be exempt; anything not recognised is a guess of "chargeable".
 */
export function cgtGuess(product: string, form: Form): { exempt: boolean; why: string } {
  if (form !== "coin") return { exempt: false, why: `a ${form} isn't legal tender` };
  const p = product.toLowerCase();
  const uk = /\b(britannia|sovereign|royal mint|queen'?s beasts|tudor beasts|royal tudor beasts|myths and legends|great engravers)\b/;
  const foreign = /\b(krugerrand|maple|eagle|buffalo|philharmonic|panda|kangaroo|kookaburra|koala|perth mint|lunar|libertad|nugget|chervonets)\b/;
  if (uk.test(p)) return { exempt: true, why: "named as a UK legal tender coin" };
  if (foreign.test(p)) return { exempt: false, why: "named as a coin from another country" };
  return { exempt: false, why: "not recognised as a UK legal tender coin" };
}

// ── Checking what's typed ───────────────────────────────────────────────────

/** Field name to what's wrong with it. Empty when it's all right. Nothing is corrected, only reported. */
export type Problems = Partial<Record<string, string>>;

/** Refused, with what's wrong with each field, so a form can say it next to the field. */
export class MetalProblems extends Error {
  constructor(readonly problems: Problems) {
    super(Object.values(problems).filter(Boolean).join(" "));
    this.name = "MetalProblems";
  }
}

export function checkLot(l: Omit<Lot, "path">, today: string): Problems {
  const p: Problems = {};
  if (!isISO(l.date)) p.date = "Give the date it was bought.";
  else if (l.date > today) p.date = "That's in the future.";
  if (!METALS.includes(l.metal)) p.metal = "Pick gold, silver, platinum or palladium.";
  if (!FORMS.includes(l.form)) p.form = "Pick coin, bar, round, scrap or jewellery.";
  if (!l.product.trim()) p.product = "Name the product.";
  if (l.year !== null && (!Number.isInteger(l.year) || l.year < 1000 || l.year > Number(today.slice(0, 4)) + 1)) p.year = "A year such as 2023, or leave it empty.";
  if (!Number.isInteger(l.quantity) || l.quantity < 1) p.quantity = "A whole number, 1 or more.";
  if (!Number.isFinite(l.grossWeight) || l.grossWeight <= 0) p.grossWeight = "More than 0.";
  if (!UNITS.includes(l.weightUnit)) p.weightUnit = "Grams or troy ounces.";
  if (!Number.isFinite(l.fineness) || l.fineness <= 0 || l.fineness > 1) p.fineness = "Between 0 and 1, such as 0.9999 or 0.9167.";
  if (!Number.isInteger(l.pricePaidTotal) || l.pricePaidTotal < 0) p.pricePaidTotal = "What you paid, all in.";
  if (!Number.isInteger(l.vatPaid) || l.vatPaid < 0) p.vatPaid = "0, or the VAT paid.";
  else if (l.vatPaid > l.pricePaidTotal) p.vatPaid = "More than the total paid.";
  if (l.spotAtPurchase !== null && (!Number.isInteger(l.spotAtPurchase) || l.spotAtPurchase <= 0)) p.spotAtPurchase = "A price per troy ounce, or leave it empty.";
  if (!/^[A-Z]{3}$/.test(l.currency)) p.currency = "A currency code such as GBP.";
  return p;
}

/** A sale's disposal, against its lot and every other sale from that lot. */
export function checkDisposal(d: Omit<Disposal, "path">, lot: Lot | undefined, disposals: Disposal[], today: string): Problems {
  const p: Problems = {};
  if (!lot) return { lotId: "That lot isn't there." };
  if (!isISO(d.date)) p.date = "Give the date it was sold.";
  else if (d.date > today) p.date = "That's in the future.";
  else if (d.date < lot.date) p.date = `Before the lot was bought (${lot.date}).`;
  const others = disposals.filter((x) => x.lotId === lot.id && x.id !== d.id).reduce((s, x) => s + x.quantity, 0);
  if (!Number.isInteger(d.quantity) || d.quantity < 1) p.quantity = "A whole number, 1 or more.";
  else if (others + d.quantity > lot.quantity) p.quantity = `Only ${lot.quantity - others} left in this lot.`;
  if (!Number.isInteger(d.proceedsTotal) || d.proceedsTotal < 0) p.proceedsTotal = "What you received, after fees.";
  if (!Number.isInteger(d.fees) || d.fees < 0) p.fees = "0, or the fees taken.";
  return p;
}

/** Disposals whose lot isn't there, or that sell more than a lot held: shown as problems, never fixed. */
export function metalProblems(lots: Lot[], disposals: Disposal[]): { path: string; why: string }[] {
  const out: { path: string; why: string }[] = [];
  const ids = new Map<string, Lot>();
  for (const l of lots) {
    if (ids.has(l.id)) out.push({ path: l.path, why: `two lots have the id ${l.id}` });
    ids.set(l.id, l);
  }
  for (const d of disposals) if (!ids.has(d.lotId)) out.push({ path: d.path, why: `this sale draws from a lot that isn't there (${d.lotId})` });
  for (const l of lots) if (leftOf(l, disposals) < 0) out.push({ path: l.path, why: `more of this lot has been sold than was bought` });
  return out;
}
