// Setting money aside for bills that come round less often than every month: what each needs a month,
// what should be put by already, and whether the pot it's kept in holds enough. Pure.

import { Bill, Every, nextDate, occurrences } from "./bills";
import { addDays, daysBetween } from "./dates";

/** Months between two of its dates. */
export const monthsIn = (e: Every): number => ({ day: e.n / 30.44, week: (e.n * 7) / 30.44, month: e.n, year: e.n * 12 })[e.unit];
/** Bills that need money put by: less often than every two months. */
export const needsSettingAside = (b: Pick<Bill, "kind" | "active" | "every">): boolean => b.kind === "bill" && b.active && monthsIn(b.every) >= 2;

export interface SetAside {
  bill: Bill;
  perMonth: number;
  next: string;
  /** What should be put by today, so it's all there on the day. */
  shouldHave: number;
}

/** The time it fell before `next`, kept on the bill's own day; one period back when it hadn't started. */
function before(b: Bill, next: string): string {
  const back = Math.ceil(monthsIn(b.every) * 31) + 7;
  return occurrences(b, addDays(next, -back), addDays(next, -1)).pop() ?? addDays(next, -Math.round(monthsIn(b.every) * 30.44));
}

export function setAsides(bills: Bill[], today: string): SetAside[] {
  const out: SetAside[] = [];
  for (const b of bills.filter(needsSettingAside)) {
    const next = nextDate(b, today);
    if (!next || (b.ends && next > b.ends)) continue;
    const prev = before(b, next);
    const span = Math.max(1, daysBetween(prev, next));
    const done = Math.min(span, Math.max(0, daysBetween(prev, today)));
    out.push({ bill: b, perMonth: Math.round(b.amount / monthsIn(b.every)), next, shouldHave: Math.round((b.amount * done) / span) });
  }
  return out.sort((a, b) => a.next.localeCompare(b.next));
}

export interface PotCheck {
  /** The pot or account it's kept in; "" for bills without one. */
  pot: string;
  items: SetAside[];
  shouldHave: number;
  perMonth: number;
}
/** Grouped by where each is kept. */
export function byPot(items: SetAside[]): PotCheck[] {
  const out: PotCheck[] = [];
  for (const s of items) {
    const pot = s.bill.setAside ?? "";
    let g = out.find((x) => x.pot.toLowerCase() === pot.toLowerCase());
    if (!g) out.push((g = { pot, items: [], shouldHave: 0, perMonth: 0 }));
    g.items.push(s);
    g.shouldHave += s.shouldHave;
    g.perMonth += s.perMonth;
  }
  return out.sort((a, b) => (a.pot ? 0 : 1) - (b.pot ? 0 : 1) || a.pot.localeCompare(b.pot));
}
