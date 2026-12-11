// Savings goals: how much is there, what goes in each month, and when it will be reached with interest. Pure.

import { addMonths, monthOf, monthsBetween } from "./dates";
import { Bill, monthly } from "./bills";
import { Account, Accounts, balance, findAccount, monthSummary, potsOf } from "./ledger";
import { Category, Row, same } from "./table";

export interface Goal {
  path: string;
  name: string;
  /** Pence. */
  target: number;
  /** When you want it by: a month or a date. */
  by: string | null;
  accounts: string[];
  /** False: paused. */
  active: boolean;
  /** The day it was marked finished. */
  done?: string | null;
  /** Its place among the goals, first first. */
  order?: number | null;
  /** A target of so many months of spending, such as an emergency fund; `target` then follows it. */
  months?: number | null;
}

/** First by the order given, then by name; finished ones last. */
export const sortGoals = (goals: Goal[]): Goal[] =>
  [...goals].sort((a, b) => Number(!!a.done) - Number(!!b.done) || (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name));
/** The target: a figure, or so many months of `perMonth` spending. */
export const targetOf = (g: Goal, perMonth: number): number => (g.months && perMonth > 0 ? Math.round(g.months * perMonth) : g.target);

export interface GoalProgress {
  goal: Goal;
  saved: number;
  /** Regular transfers into its accounts, pence a month. */
  monthly: number;
  percent: number;
  reached: boolean;
  /** The month it's reached at this rate; null when it never is (within 50 years). */
  month: string | null;
  /** What to put in each month to make the date; null without a date. */
  needed: number | null;
  onTrack: boolean | null;
}

const rateOf = (accounts: Account[], balances: number[]): number => {
  const sum = balances.reduce((s, b) => s + Math.max(0, b), 0);
  if (!sum) return accounts.length ? accounts.reduce((s, a) => s + a.rate, 0) / accounts.length : 0;
  return accounts.reduce((s, a, i) => s + (a.rate * Math.max(0, balances[i])) / sum, 0);
};

/** The balance after some months of paying in, with a yearly rate (percent) paid monthly. */
export function grow(start: number, perMonth: number, rate: number, months: number): number {
  const r = Math.pow(1 + rate / 100, 1 / 12) - 1;
  let b = start;
  for (let i = 0; i < months; i++) b = b * (1 + r) + perMonth;
  return Math.round(b);
}
export function monthsTo(start: number, target: number, perMonth: number, rate: number, max = 600): number | null {
  const r = Math.pow(1 + rate / 100, 1 / 12) - 1;
  let b = start;
  for (let i = 0; i <= max; i++) {
    if (Math.round(b) >= target) return i;
    b = b * (1 + r) + perMonth;
  }
  return null;
}
export function neededPerMonth(start: number, target: number, rate: number, months: number): number {
  if (months <= 0) return Math.max(0, target - start);
  const r = Math.pow(1 + rate / 100, 1 / 12) - 1;
  const f = Math.pow(1 + r, months);
  const gap = target - start * f;
  return Math.max(0, Math.ceil(r ? (gap * r) / (f - 1) : gap / months));
}

export function goalProgress(goal: Goal, rows: Row[], bills: Bill[], ix: Accounts, today: string, extra = 0): GoalProgress {
  // An account counts with its pots, and a pot that's ticked as well still counts once.
  const named = goal.accounts.map((n) => findAccount(ix, n)).filter((a): a is Account => !!a);
  const accounts = [...new Set(named.flatMap((a) => [a, ...potsOf(a, ix.values())]))];
  const balances = accounts.map((a) => balance(a, rows, today) ?? 0);
  const saved = balances.reduce((s, b) => s + b, 0);
  const inGoal = (name: string | null): boolean => !!name && accounts.some((a) => same(a.name, name));
  let perMonth = extra;
  for (const b of bills) {
    if (!b.active || b.kind !== "transfer") continue;
    if (inGoal(b.to) && !inGoal(b.account)) perMonth += monthly(b);
    if (!inGoal(b.to) && inGoal(b.account)) perMonth -= monthly(b);
  }
  const rate = rateOf(accounts, balances);
  const now = monthOf(today);
  const n = monthsTo(saved, goal.target, perMonth, rate);
  const left = goal.by ? monthsBetween(now, monthOf(goal.by)) : null;
  return {
    goal,
    saved,
    monthly: perMonth,
    percent: goal.target > 0 ? Math.max(0, Math.min(100, (saved / goal.target) * 100)) : 0,
    reached: saved >= goal.target,
    month: n === null ? null : addMonths(now, n),
    needed: left === null ? null : neededPerMonth(saved, goal.target, rate, left),
    onTrack: left === null ? null : n !== null && n <= Math.max(0, left),
  };
}

/** What a month usually costs: all spending, bills included, averaged over the last full months logged. */
export function monthlySpending(months: string[], rows: Row[], ix: Accounts, cats: Category[]): number {
  if (!months.length) return 0;
  return Math.round(months.reduce((s, m) => s + monthSummary(m, "mine", rows, ix, cats).spent, 0) / months.length);
}
