// Product presets for metal purchases: a few common UK products built in, and your own kept in the
// Ledger's Metals/Presets.md as a table (so they sync, and are encrypted with the rest). A preset fills
// the form; every field stays yours to change. Pure.

import type { Form, Metal, WeightUnit } from "./metals";
import { FORMS, METALS, UNITS } from "./metals";

export interface Preset {
  product: string;
  metal: Metal;
  form: Form;
  /** Weight of one item, as minted (gross), in `unit`. */
  weight: number;
  unit: WeightUnit;
  fineness: number;
  cgtExempt: boolean;
  /** Yours, from Presets.md; false for the ones built in. */
  own: boolean;
}

const p = (product: string, metal: Metal, form: Form, weight: number, unit: WeightUnit, fineness: number, cgtExempt: boolean): Preset => ({ product, metal, form, weight, unit, fineness, cgtExempt, own: false });

/**
 * Built in. Coin weights are the minted (gross) weight with the alloy's fineness, so the fine weight
 * comes out as the coin's metal content: a Sovereign is 7.98805 g of 22 carat (0.9167) gold. Bars are
 * their stated weight. UK legal tender coins are outside Capital Gains Tax; bars and foreign coins aren't.
 */
export const BUILT_IN: Preset[] = [
  p("Gold Britannia 1oz", "gold", "coin", 31.21, "g", 0.9999, true),
  p("Gold Britannia 1/2oz", "gold", "coin", 15.6, "g", 0.9999, true),
  p("Gold Britannia 1/4oz", "gold", "coin", 7.8, "g", 0.9999, true),
  p("Gold Britannia 1/10oz", "gold", "coin", 3.13, "g", 0.9999, true),
  p("Gold Sovereign", "gold", "coin", 7.98805, "g", 0.9167, true),
  p("Gold Half Sovereign", "gold", "coin", 3.994, "g", 0.9167, true),
  p("Silver Britannia 1oz", "silver", "coin", 31.21, "g", 0.999, true),
  p("Krugerrand 1oz", "gold", "coin", 33.93, "g", 0.9167, false),
  p("Gold Maple Leaf 1oz", "gold", "coin", 31.11, "g", 0.9999, false),
  p("Silver Maple Leaf 1oz", "silver", "coin", 31.11, "g", 0.9999, false),
  p("Gold bar 1oz", "gold", "bar", 1, "ozt", 0.9999, false),
  p("Gold bar 20g", "gold", "bar", 20, "g", 0.9999, false),
  p("Gold bar 50g", "gold", "bar", 50, "g", 0.9999, false),
  p("Gold bar 100g", "gold", "bar", 100, "g", 0.9999, false),
  p("Gold bar 1kg", "gold", "bar", 1000, "g", 0.9999, false),
  p("Silver bar 100g", "silver", "bar", 100, "g", 0.999, false),
  p("Silver bar 1kg", "silver", "bar", 1000, "g", 0.999, false),
];

export const PRESETS_NOTE = "Metals/Presets.md";
const HEAD = "| Product | Metal | Form | Weight | Unit | Fineness | CGT exempt |";
const RULE = "| --- | --- | --- | ---: | --- | ---: | --- |";
const INTRO = "# Metal presets\n\nYour own products for the metal purchase window. Each row fills the form; every field can still be changed there.\n\n";

const cells = (line: string): string[] => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

/** Your presets from the note's table. Rows that don't make sense are left out, not guessed at. */
export function readPresets(text: string): Preset[] {
  const out: Preset[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim().startsWith("|") || line.includes("---") || line.trim() === HEAD) continue;
    const [product, metal, form, weight, unit, fineness, cgt] = cells(line);
    const w = Number(weight);
    const f = Number(fineness);
    if (!product || !(METALS as readonly string[]).includes(metal) || !(FORMS as readonly string[]).includes(form) || !(UNITS as readonly string[]).includes(unit)) continue;
    if (!(w > 0) || !(f > 0 && f <= 1)) continue;
    out.push({ product, metal: metal as Metal, form: form as Form, weight: w, unit: unit as WeightUnit, fineness: f, cgtExempt: /^(yes|true)$/i.test(cgt ?? ""), own: true });
  }
  return out;
}

const row = (x: Preset): string => `| ${x.product.replace(/\|/g, "/")} | ${x.metal} | ${x.form} | ${x.weight} | ${x.unit} | ${x.fineness} | ${x.cgtExempt ? "yes" : "no"} |`;

/** The note with a preset added, or put in place of one with the same product name. */
export function withPreset(text: string, preset: Preset): string {
  const keep = readPresets(text).filter((x) => x.product.toLowerCase() !== preset.product.toLowerCase());
  return `${INTRO}${HEAD}\n${RULE}\n${[...keep, { ...preset, own: true }].sort((a, b) => a.product.localeCompare(b.product)).map(row).join("\n")}\n`;
}
/** The note without a preset. */
export function withoutPreset(text: string, product: string): string {
  const keep = readPresets(text).filter((x) => x.product.toLowerCase() !== product.toLowerCase());
  return `${INTRO}${HEAD}\n${RULE}\n${keep.map(row).join("\n")}${keep.length ? "\n" : ""}`;
}

/** Yours first, then the built-in ones you haven't replaced with your own of the same name. */
export const allPresets = (own: Preset[]): Preset[] => [...own, ...BUILT_IN.filter((b) => !own.some((o) => o.product.toLowerCase() === b.product.toLowerCase()))];

/** Presets whose name has a word starting with what's typed, best first. */
export function matchPresets(all: Preset[], typed: string, max = 6): Preset[] {
  const q = typed.trim().toLowerCase();
  if (!q) return [];
  const words = (s: string) => s.toLowerCase().split(/[\s/]+/);
  const hits = all.filter((x) => x.product.toLowerCase().includes(q) || q.split(/\s+/).every((t) => words(x.product).some((w) => w.startsWith(t))));
  return hits.sort((a, b) => Number(!a.product.toLowerCase().startsWith(q)) - Number(!b.product.toLowerCase().startsWith(q)) || Number(b.own) - Number(a.own)).slice(0, max);
}
