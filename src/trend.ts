// One category or one payee over time: a month at a time, its average, its highest month, and the last
// three months against the three before. Pure.

import { Accounts, Side, effect, incomeNames } from "./ledger";
import { addMonths, monthOf } from "./dates";
import { Category, Row, mainOf, same } from "./table";

export interface Pick {
  kind: "category" | "payee";
  name: string;
}
export interface Trend {
  months: string[];
  values: number[];
  rows: Row[];
  average: number;
  high: { month: string; value: number } | null;
  /** Last three months against the three before, as a change; null without both. */
  recent: { now: number; before: number } | null;
}

/** Whether an entry belongs to what's picked: its main category, or the payee's name. */
export const inPick = (r: Row, p: Pick): boolean => (p.kind === "payee" ? same(r.what.trim(), p.name) : !r.to && same(mainOf(r.category), p.name));

export function trend(p: Pick, today: string, n: number, side: Side, rows: Row[], ix: Accounts, cats: Category[]): Trend {
  const now = monthOf(today);
  const months = Array.from({ length: n }, (_, i) => addMonths(now, i - n + 1));
  const income = incomeNames(cats);
  const values = months.map(() => 0);
  const picked: Row[] = [];
  for (const r of rows) {
    if (!inPick(r, p)) continue;
    const i = months.indexOf(monthOf(r.date));
    if (i < 0) continue;
    const e = effect(r, side, ix, income);
    if (e.kind === "none") continue;
    // Spending counts up; income counts up too when it's income that's picked.
    values[i] += e.kind === "income" ? e.amount : e.kind === "spending" ? e.amount : 0;
    picked.push(r);
  }
  // From the first month with anything in it, so months before don't pull the average down.
  const first = values.findIndex((v) => v !== 0);
  const live = first < 0 ? [] : values.slice(first);
  const average = live.length ? Math.round(live.reduce((a, b) => a + b, 0) / live.length) : 0;
  const hi = live.length ? Math.max(...live) : 0;
  const sum3 = (from: number) => values.slice(from, from + 3).reduce((a, b) => a + b, 0);
  return {
    months, values, average,
    rows: picked.sort((a, b) => b.date.localeCompare(a.date)),
    high: live.length ? { month: months[values.indexOf(hi)], value: hi } : null,
    recent: live.length >= 6 ? { now: sum3(n - 3), before: sum3(n - 6) } : null,
  };
}
