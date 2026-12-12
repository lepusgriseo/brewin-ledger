// The rest of the Metals tab, worked out: filters for the holdings, the split by metal, cost basis over
// time, where it's kept, and what happened lately. Pure.

import { Disposal, FORMS, Form, Lot, METALS, Metal, costHeld, fineOzt, leftOf, meltValue } from "./metals";
import type { Spot } from "./metalHoldings";
import { Sale } from "./metalSales";

// ── Filters ────────────────────────────────────────────────────────────────

export type CgtFilter = "" | "exempt" | "chargeable";
export interface LotFilter {
  metal: Metal | "";
  form: Form | "";
  /** A storage place as written, or NO_PLACE for lots with none. */
  storage: string;
  cgt: CgtFilter;
}
export const NO_FILTER: LotFilter = { metal: "", form: "", storage: "", cgt: "" };
export const NO_PLACE = "\u0000none";
export const isFiltered = (f: LotFilter): boolean => !!(f.metal || f.form || f.storage || f.cgt);
const placeKey = (s: string): string => s.trim().toLowerCase();

export function matchesFilter(l: Lot, f: LotFilter): boolean {
  if (f.metal && l.metal !== f.metal) return false;
  if (f.form && l.form !== f.form) return false;
  if (f.storage && (f.storage === NO_PLACE ? !!l.storage.trim() : placeKey(l.storage) !== placeKey(f.storage))) return false;
  if (f.cgt && l.cgtExempt !== (f.cgt === "exempt")) return false;
  return true;
}

/** What each filter can be set to: only values that some held lot has, so no choice ever shows nothing. */
export function filterChoices(lots: Lot[], disposals: Disposal[]): { metal: Metal[]; form: Form[]; storage: string[]; noPlace: boolean; cgt: CgtFilter[] } {
  const held = lots.filter((l) => leftOf(l, disposals) > 0);
  const places = new Map<string, string>();
  for (const l of held) if (l.storage.trim() && !places.has(placeKey(l.storage))) places.set(placeKey(l.storage), l.storage.trim());
  return {
    metal: METALS.filter((m) => held.some((l) => l.metal === m)),
    form: FORMS.filter((x) => held.some((l) => l.form === x)),
    storage: [...places.values()].sort((a, b) => a.localeCompare(b)),
    noPlace: held.some((l) => !l.storage.trim()),
    cgt: (["exempt", "chargeable"] as const).filter((c) => held.some((l) => l.cgtExempt === (c === "exempt"))),
  };
}

/** A saved filter whose value no held lot has any more is dropped, so the table never hides everything for a stale reason. */
export function validFilter(f: LotFilter, choices: ReturnType<typeof filterChoices>): LotFilter {
  return {
    metal: f.metal && choices.metal.includes(f.metal) ? f.metal : "",
    form: f.form && choices.form.includes(f.form) ? f.form : "",
    storage: f.storage === NO_PLACE ? (choices.noPlace ? NO_PLACE : "") : choices.storage.some((s) => placeKey(s) === placeKey(f.storage)) ? f.storage : "",
    cgt: f.cgt && choices.cgt.includes(f.cgt) ? f.cgt : "",
  };
}

// ── Allocation ─────────────────────────────────────────────────────────────

/** What's held, by metal: at melt value when every metal held has a price, otherwise all at cost (never mixed). */
export function allocation(lots: Lot[], disposals: Disposal[], spot: Spot): { by: "melt" | "cost"; total: number; parts: { metal: Metal; value: number; share: number }[] } {
  const held = lots.map((l) => ({ l, left: leftOf(l, disposals) })).filter((x) => x.left > 0);
  const metals = METALS.filter((m) => held.some((x) => x.l.metal === m));
  const priced = metals.length > 0 && metals.every((m) => (spot[m] ?? 0) > 0);
  const value = (m: Metal) =>
    held
      .filter((x) => x.l.metal === m)
      .reduce((s, x) => s + (priced ? meltValue(fineOzt(x.l, x.left), spot[m]!) : Math.round((x.l.pricePaidTotal * x.left) / x.l.quantity)), 0);
  const parts = metals.map((metal) => ({ metal, value: value(metal), share: 0 }));
  const total = parts.reduce((s, p) => s + p.value, 0);
  for (const p of parts) p.share = total > 0 ? p.value / total : 0;
  return { by: priced ? "melt" : "cost", total, parts };
}

// ── Cost basis over time ───────────────────────────────────────────────────

/**
 * What the metal held cost, on each day it changed (a purchase or a sale) and today: the steps of a
 * step chart. Not its value: past prices aren't available, and a curve isn't invented in their place.
 */
export function costSteps(lots: Lot[], disposals: Disposal[], today: string): { date: string; value: number }[] {
  const days = [...new Set([...lots.map((l) => l.date), ...disposals.map((d) => d.date)])].filter((x) => x <= today).sort();
  if (!days.length) return [];
  const out = days.map((date) => ({ date, value: costHeld(lots, disposals, date) }));
  if (out[out.length - 1].date !== today) out.push({ date: today, value: out[out.length - 1].value });
  return out;
}

// ── Storage ────────────────────────────────────────────────────────────────

export interface Place {
  /** As first written; "" when not set. */
  place: string;
  items: number;
  cost: number;
  /** Null when a metal kept there has no price. */
  melt: number | null;
  /** Of those items, how many are exempt from CGT. */
  exempt: number;
}
/** Where what's held is kept: items, cost and melt value per place, the most valuable first, unset last. */
export function storageSummary(lots: Lot[], disposals: Disposal[], spot: Spot): Place[] {
  const by = new Map<string, Place>();
  for (const l of lots) {
    const left = leftOf(l, disposals);
    if (left <= 0) continue;
    const k = placeKey(l.storage);
    const p = by.get(k) ?? { place: l.storage.trim(), items: 0, cost: 0, melt: 0, exempt: 0 };
    p.items += left;
    p.cost += Math.round((l.pricePaidTotal * left) / l.quantity);
    const s = spot[l.metal];
    p.melt = p.melt === null || !s ? null : p.melt + meltValue(fineOzt(l, left), s);
    if (l.cgtExempt) p.exempt += left;
    by.set(k, p);
  }
  return [...by.values()].sort((a, b) => (!a.place ? 1 : !b.place ? -1 : (b.melt ?? b.cost) - (a.melt ?? a.cost) || a.place.localeCompare(b.place)));
}

// ── Recent activity ───────────────────────────────────────────────────────

export type Activity = { kind: "bought"; date: string; lot: Lot } | { kind: "sold"; date: string; sale: Sale };
/** The last purchases and sales, interleaved, newest first; on the same day, the sale after the purchase. */
export function recentActivity(lots: Lot[], sales: Sale[], n = 10): Activity[] {
  const all: Activity[] = [...lots.map((lot) => ({ kind: "bought" as const, date: lot.date, lot })), ...sales.map((sale) => ({ kind: "sold" as const, date: sale.date, sale }))];
  return all.sort((a, b) => b.date.localeCompare(a.date) || (a.kind === b.kind ? 0 : a.kind === "sold" ? -1 : 1)).slice(0, n);
}
