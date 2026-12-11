// What a category has left, or has overspent, carried into the next month: chosen per category, and
// counted from the month it was turned on. Kept in Budget.md under "Carry over", a table older versions
// leave alone. Pure.

import { Accounts, Side, monthSummary } from "./ledger";
import { addMonths, isMonth } from "./dates";
import { Category, Row, insertAfter, joinRow, readTable, replaceLine, same } from "./table";

/** both: what's left and what's overspent; left: only what's left; over: only what's overspent. */
export type CarryMode = "both" | "left" | "over";
export interface CarryRule {
  category: string;
  mode: CarryMode;
  /** The first month whose result carries on into the next. */
  from: string;
  line: number;
  raw: string;
}
export const CARRY_WORDS: Record<CarryMode, string> = { both: "What's left and overspent", left: "Only what's left", over: "Only what's overspent" };

const NEED = ["category", "carries", "from"];
const HEAD = "## Carry over";
const WORDS = "Categories whose budget carries into the next month, counted from the month shown.";

function modeOf(s: string): CarryMode | null {
  const t = s.toLowerCase();
  const left = t.includes("left");
  const over = t.includes("over");
  return left && over ? "both" : left ? "left" : over ? "over" : null;
}

export function readCarry(text: string): CarryRule[] {
  const out: CarryRule[] = [];
  for (const { cells: c, line, raw } of readTable(text, NEED)?.rows ?? []) {
    const mode = modeOf(c.carries ?? "");
    const from = (c.from ?? "").trim();
    if (!c.category || !mode || !isMonth(from) || out.some((x) => same(x.category, c.category))) continue;
    out.push({ category: c.category, mode, from, line, raw });
  }
  return out;
}

/**
 * Sets how each named category carries over (null: it doesn't). A category that already carried keeps
 * the month it started from; a new one starts from `month`.
 */
export function setCarry(text: string, wanted: { category: string; mode: CarryMode | null; was?: string }[], month: string): string {
  let t = text;
  for (const w of wanted) {
    const at = readCarry(t).find((x) => same(x.category, w.was ?? w.category));
    if (!w.mode) {
      if (at) t = replaceLine(t, at, null);
      continue;
    }
    const line = joinRow([w.category, CARRY_WORDS[w.mode], at?.from ?? month]);
    if (at) {
      if (at.raw !== line) t = replaceLine(t, at, line);
      continue;
    }
    const table = readTable(t, NEED);
    t = table ? insertAfter(t, table.lastLine, line) : `${t.replace(/\s*$/, "")}\n\n${HEAD}\n\n${WORDS}\n\n${joinRow(["Category", "Carries", "From"])}\n| --- | --- | --- |\n${line}\n`;
  }
  return t;
}

export interface Carried {
  mine: number;
  joint: number;
}

/**
 * What each carrying category brings into `month`, on each side. `base` gives the month's budgets
 * without anything carried. A side with no budget that month carries nothing on, and starts again.
 */
export function carriedInto(month: string, rules: CarryRule[], rows: Row[], ix: Accounts, base: (month: string) => Category[]): Map<string, Carried> {
  const out = new Map<string, Carried>();
  const live = rules.filter((r) => r.from < month);
  if (!live.length) return out;
  const start = live.map((r) => r.from).sort()[0];
  const spentIn = new Map<string, Map<string, number>>();
  const spent = (m: string, side: Side, name: string): number => {
    const k = `${m}|${side}`;
    let s = spentIn.get(k);
    if (!s) {
      s = new Map(monthSummary(m, side, rows, ix, base(m)).lines.map((l) => [l.name.toLowerCase(), l.spent]));
      spentIn.set(k, s);
    }
    return s.get(name.toLowerCase()) ?? 0;
  };
  for (const r of live) {
    const c: Carried = { mine: 0, joint: 0 };
    for (let m = start; m < month; m = addMonths(m, 1)) {
      if (m < r.from) continue;
      const cat = base(m).find((x) => same(x.name, r.category) && x.kind === "spending");
      for (const side of ["mine", "joint"] as const) {
        const budget = cat?.[side] ?? null;
        if (budget === null) {
          c[side] = 0;
          continue;
        }
        const left = budget + c[side] - spent(m, side, r.category);
        c[side] = r.mode === "both" ? left : r.mode === "left" ? Math.max(0, left) : Math.min(0, left);
      }
    }
    if (c.mine || c.joint) out.set(r.category.toLowerCase(), c);
  }
  return out;
}

/** The month's budgets with what's carried in added. */
export function withCarried(cats: Category[], carried: Map<string, Carried>): Category[] {
  if (!carried.size) return cats;
  return cats.map((c) => {
    const k = carried.get(c.name.toLowerCase());
    if (!k || c.kind !== "spending") return c;
    return { ...c, mine: c.mine === null ? null : c.mine + k.mine, joint: c.joint === null ? null : c.joint + k.joint };
  });
}
