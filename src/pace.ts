// Spending pace: a category that's under its budget today but, at the rate it's going and with the
// bills still to come, will be over it by the end of the month. Pure.

import { Accounts, Side, effect, incomeNames, isPosted } from "./ledger";
import { Bill, posting, upcoming } from "./bills";
import { addDays, monthEnd, monthOf } from "./dates";
import { Category, Row, same } from "./table";

export interface Pace {
  category: string;
  spent: number;
  budget: number;
  /** Where it'll be at the end of the month at this rate, bills included. */
  projected: number;
  /** The day it's likely to go over. */
  overOn: string;
}
/** Days in before a pace means anything. */
export const PACE_FROM_DAY = 5;

export function headingOver(today: string, side: Side, rows: Row[], ix: Accounts, cats: Category[], bills: Bill[]): Pace[] {
  const month = monthOf(today);
  const day = Number(today.slice(8, 10));
  if (day < PACE_FROM_DAY) return [];
  const end = monthEnd(month);
  const income = incomeNames(cats);
  const spent = new Map<string, { all: number; own: number }>();
  const key = (name: string) => cats.find((c) => same(c.name, name))?.name.toLowerCase() ?? name.toLowerCase();
  for (const r of rows) {
    if (monthOf(r.date) !== month || r.date > today) continue;
    const e = effect(r, side, ix, income);
    if (e.kind !== "spending") continue;
    const k = key(e.category);
    const s = spent.get(k) ?? { all: 0, own: 0 };
    s.all += e.amount;
    // Bills come round on their own, so they don't set the pace.
    if (!isPosted(r)) s.own += e.amount;
    spent.set(k, s);
  }
  const toCome = new Map<string, { date: string; amount: number }[]>();
  for (const u of upcoming(bills.filter((b) => b.kind === "bill"), today, end)) {
    if (u.date <= today) continue;
    const e = effect({ ...posting(u.bill, u.date), path: "", line: -1, raw: "" }, side, ix, income);
    if (e.kind !== "spending") continue;
    const k = key(e.category);
    toCome.set(k, [...(toCome.get(k) ?? []), { date: u.date, amount: e.amount }]);
  }
  const out: Pace[] = [];
  for (const c of cats) {
    const budget = c.kind === "spending" ? c[side] : null;
    if (budget === null || budget <= 0) continue;
    const k = c.name.toLowerCase();
    const s = spent.get(k) ?? { all: 0, own: 0 };
    if (s.all > budget) continue;
    const rate = s.own / day;
    const bills = toCome.get(k) ?? [];
    const left = Number(end.slice(8, 10)) - day;
    const projected = Math.round(s.all + rate * left + bills.reduce((t, b) => t + b.amount, 0));
    if (projected <= budget) continue;
    let overOn = end;
    for (let n = 1, d = addDays(today, 1); d <= end; n++, d = addDays(d, 1)) {
      if (s.all + rate * n + bills.filter((b) => b.date <= d).reduce((t, b) => t + b.amount, 0) > budget) {
        overOn = d;
        break;
      }
    }
    out.push({ category: c.name, spent: s.all, budget, projected, overOn });
  }
  return out;
}
