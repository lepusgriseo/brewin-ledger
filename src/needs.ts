// Needs, wants and what's kept: a month's spending split the 50/30/20 way, against what came in.
// Which categories are needs is kept in Budget.md under "Needs and wants". Pure.

import { CategoryLine } from "./ledger";
import { insertAfter, joinRow, readTable, replaceLine, same } from "./table";

export type NeedKind = "need" | "want";
export interface NeedRule {
  category: string;
  is: NeedKind;
  line: number;
  raw: string;
}
const NEED = ["category", "is"];
const HEAD = "## Needs and wants";
const WORDS = "Needs are what you'd have to pay whatever happens: rent, bills, food. Wants are the rest.";

export function readNeeds(text: string): NeedRule[] {
  const out: NeedRule[] = [];
  for (const { cells: c, line, raw } of readTable(text, NEED, ["carries", "mine"])?.rows ?? []) {
    const is = /need/i.test(c.is ?? "") ? "need" : /want/i.test(c.is ?? "") ? "want" : null;
    if (c.category && is && !out.some((x) => same(x.category, c.category))) out.push({ category: c.category, is, line, raw });
  }
  return out;
}

/** Sets whether each is a need or a want (null: not sorted). `was`: its name before a rename. */
export function setNeeds(text: string, wanted: { category: string; is: NeedKind | null; was?: string }[]): string {
  let t = text;
  for (const w of wanted) {
    const at = readNeeds(t).find((x) => same(x.category, w.was ?? w.category));
    const line = w.is ? joinRow([w.category, w.is === "need" ? "Need" : "Want"]) : null;
    if (at) {
      if (at.raw !== line) t = replaceLine(t, at, line);
      continue;
    }
    if (!line) continue;
    const table = readTable(t, NEED, ["carries", "mine"]);
    t = table ? insertAfter(t, table.lastLine, line) : `${t.replace(/\s*$/, "")}\n\n${HEAD}\n\n${WORDS}\n\n${joinRow(["Category", "Is"])}\n| --- | --- |\n${line}\n`;
  }
  return t;
}

export interface Split {
  income: number;
  needs: number;
  wants: number;
  /** Spending in categories not yet sorted. */
  unsorted: number;
  unsortedNames: string[];
  /** What came in and wasn't spent. */
  kept: number;
  /** Shares of what came in, 0–100; null with nothing in. */
  pct: { needs: number; wants: number; unsorted: number; kept: number } | null;
}
export function split(income: number, lines: CategoryLine[], rules: NeedRule[]): Split {
  const s: Split = { income, needs: 0, wants: 0, unsorted: 0, unsortedNames: [], kept: 0, pct: null };
  for (const l of lines) {
    if (l.spent <= 0) continue;
    const is = rules.find((r) => same(r.category, l.name))?.is;
    if (is === "need") s.needs += l.spent;
    else if (is === "want") s.wants += l.spent;
    else {
      s.unsorted += l.spent;
      s.unsortedNames.push(l.name);
    }
  }
  s.kept = income - s.needs - s.wants - s.unsorted;
  if (income > 0) {
    const p = (v: number) => Math.round((v / income) * 100);
    s.pct = { needs: p(s.needs), wants: p(s.wants), unsorted: p(s.unsorted), kept: p(s.kept) };
  }
  return s;
}

/** "50/30/20" → [50, 30, 20]; null if it isn't three numbers adding up to 100. */
export function readRule(s: string): [number, number, number] | null {
  const n = s.split(/[/,\s]+/).filter(Boolean).map(Number);
  return n.length === 3 && n.every((x) => Number.isFinite(x) && x >= 0) && n[0] + n[1] + n[2] === 100 ? [n[0], n[1], n[2]] : null;
}
