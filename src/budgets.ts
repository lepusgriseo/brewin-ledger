// Budgets that differ from today's: what a category had before it was changed ("to 2026-11", every
// month up to and including that one), and a budget for one month only ("2026-12"). Kept in a second
// table in Budget.md, after the current one, so versions that don't know about it leave it alone. Pure.

import { addMonths, isMonth } from "./dates";
import { plainMoney, toPence } from "./money";
import { Category, insertAfter, joinRow, readTable, replaceLine, same } from "./table";

export interface OtherBudget {
  /** The month it's for, or the last month it applied to. */
  month: string;
  /** True: that month only. False: every month up to and including it. */
  only: boolean;
  category: string;
  mine: number | null;
  joint: number | null;
  line: number;
  raw: string;
}

const NEED = ["when", "category", "mine", "joint"];
const HEAD = "## Other months";
const WORDS = "Budgets that differ from the table above. *to 2026-11* is what a category had up to and including that month, before it was changed. A month on its own is a budget for that month only.";
const TABLE = `${joinRow(["When", "Category", "Mine", "Joint"])}\n| --- | --- | ---: | ---: |`;

const whenOf = (o: Pick<OtherBudget, "month" | "only">): string => (o.only ? o.month : `to ${o.month}`);
const lineOf = (o: Omit<OtherBudget, "line" | "raw">): string =>
  joinRow([whenOf(o), o.category, o.mine === null ? "" : plainMoney(o.mine), o.joint === null ? "" : plainMoney(o.joint)]);

export function readOther(text: string): OtherBudget[] {
  const out: OtherBudget[] = [];
  for (const { cells: c, line, raw } of readTable(text, NEED)?.rows ?? []) {
    const m = /^(to\s+)?(\d{4}-\d{2})$/i.exec((c.when ?? "").trim());
    if (!m || !isMonth(m[2]) || !c.category) continue;
    out.push({ month: m[2], only: !m[1], category: c.category, mine: toPence(c.mine ?? ""), joint: toPence(c.joint ?? ""), line, raw });
  }
  return out;
}

/** The categories with the budgets they had in `month`. Ones since removed come back for the months they had a budget. */
export function budgetAt(month: string, cats: Category[], other: OtherBudget[]): Category[] {
  const pick = (name: string): OtherBudget | null => {
    const mine = other.filter((o) => same(o.category, name));
    return mine.find((o) => o.only && o.month === month) ?? mine.filter((o) => !o.only && o.month >= month).sort((a, b) => a.month.localeCompare(b.month))[0] ?? null;
  };
  const out = cats.map((c) => {
    const o = c.kind === "spending" ? pick(c.name) : null;
    return o ? { ...c, mine: o.mine, joint: o.joint } : c;
  });
  for (const name of new Set(other.map((o) => o.category.toLowerCase()))) {
    if (cats.some((c) => same(c.name, name))) continue;
    const o = pick(name);
    if (o && (o.mine !== null || o.joint !== null)) out.push({ name: o.category, kind: "spending", mine: o.mine, joint: o.joint, subs: [] });
  }
  return out;
}

/** Adds rows to a Budget.md text; makes the table, after everything else, when there isn't one. */
function addRows(text: string, rows: Omit<OtherBudget, "line" | "raw">[]): string {
  let t = text;
  for (const r of rows) {
    const table = readTable(t, NEED);
    t = table ? insertAfter(t, table.lastLine, lineOf(r)) : `${t.replace(/\s*$/, "")}\n\n${HEAD}\n\n${WORDS}\n\n${TABLE}\n${lineOf(r)}\n`;
  }
  return t;
}

/**
 * Before the budget changes in `month`: each spending category whose budget changes (or that goes)
 * keeps what it had for the months before. A change already kept for that month isn't kept twice,
 * so changing it again the same month doesn't lose what it was.
 */
export function keepPast(text: string, before: Category[], after: Category[], month: string, first: string | null, renames: [string, string][] = []): string {
  const prev = addMonths(month, -1);
  const other = readOther(text);
  const rows: Omit<OtherBudget, "line" | "raw">[] = [];
  // Nothing logged before this month: there's no earlier month for it to change.
  const kept = (name: string) => other.some((o) => !o.only && o.month === prev && same(o.category, name));
  if (first && first <= prev) {
    for (const b of before.filter((c) => c.kind === "spending")) {
      const newName = renames.find(([from]) => same(from, b.name))?.[1] ?? b.name;
      const a = after.find((c) => same(c.name, newName));
      const changed = !a || a.kind !== "spending" || a.mine !== b.mine || a.joint !== b.joint;
      if (!changed || kept(b.name)) continue;
      const was = budgetAt(prev, before, other).find((c) => same(c.name, b.name))!;
      rows.push({ month: prev, only: false, category: newName, mine: was.mine, joint: was.joint });
    }
    // A category new this month had no budget before it.
    for (const a of after.filter((c) => c.kind === "spending" && (c.mine !== null || c.joint !== null))) {
      const old = renames.find(([, to]) => same(to, a.name))?.[0] ?? a.name;
      if (before.some((c) => same(c.name, old) && c.kind === "spending") || kept(a.name)) continue;
      const was = budgetAt(prev, [], other).find((c) => same(c.name, a.name));
      rows.push({ month: prev, only: false, category: a.name, mine: was?.mine ?? null, joint: was?.joint ?? null });
    }
  }
  // A renamed category's earlier rows take its new name too.
  let t = text;
  for (const o of [...other].reverse()) {
    const to = renames.find(([from]) => same(from, o.category))?.[1];
    if (to) t = replaceLine(t, o, lineOf({ ...o, category: to }));
  }
  return addRows(t, rows);
}

/** Sets, or with both null removes, a category's budget for one month only. */
export function setMonth(text: string, month: string, category: string, mine: number | null, joint: number | null): string {
  const at = readOther(text).find((o) => o.only && o.month === month && same(o.category, category));
  if (at) return replaceLine(text, at, mine === null && joint === null ? null : lineOf({ ...at, mine, joint }));
  return mine === null && joint === null ? text : addRows(text, [{ month, only: true, category, mine, joint }]);
}
