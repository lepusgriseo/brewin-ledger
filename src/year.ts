// A year at a glance, calendar or tax year: each month's income and spending, each category by month with
// its monthly average, and the same months a year before. Pure.

import { Accounts, Side, monthSummary } from "./ledger";
import { addMonths, monthOf } from "./dates";
import { Category, Row } from "./table";
import { taxYear } from "./isa";

export type YearKind = "calendar" | "tax";
export interface YearSpan {
  /** First and last month (a tax year is April to March, by month). */
  months: string[];
  label: string;
}
export function yearSpan(kind: YearKind, date: string): YearSpan {
  if (kind === "calendar") {
    const y = date.slice(0, 4);
    return { months: Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, "0")}`), label: y };
  }
  const t = taxYear(date);
  const first = t.from.slice(0, 7);
  return { months: Array.from({ length: 12 }, (_, i) => addMonths(first, i)), label: `Tax year ${t.label}` };
}

export interface YearCategory {
  name: string;
  byMonth: number[];
  total: number;
  /** Over the months gone so far. */
  average: number;
  lastYear: number;
}
export interface YearReport {
  span: YearSpan;
  /** Months up to and including this one. */
  gone: number;
  income: number[];
  spent: number[];
  totals: { income: number; spent: number; kept: number };
  lastYear: { income: number; spent: number; kept: number };
  categories: YearCategory[];
}

export function yearReport(span: YearSpan, today: string, side: Side, rows: Row[], ix: Accounts, catsAt: (month: string) => Category[]): YearReport {
  const now = monthOf(today);
  // Months gone, from the first one with anything logged: an average isn't pulled down by months before the Ledger.
  const first = rows.reduce<string | null>((m, r) => (!m || r.date < m ? r.date : m), null);
  const start = first ? monthOf(first) : now;
  const live = span.months.filter((m) => m <= now && m >= start);
  const gone = Math.max(1, span.months.filter((m) => m <= now).length);
  const counted = Math.max(1, live.length);
  const sums = span.months.map((m) => monthSummary(m, side, rows, ix, catsAt(m)));
  // The year before, over the same number of months, so a part year is set against a part year.
  const before = span.months.slice(0, gone).map((m) => monthSummary(addMonths(m, -12), side, rows, ix, catsAt(addMonths(m, -12))));
  const cats = new Map<string, YearCategory>();
  const cat = (name: string) => {
    const k = name.toLowerCase();
    let c = cats.get(k);
    if (!c) cats.set(k, (c = { name, byMonth: span.months.map(() => 0), total: 0, average: 0, lastYear: 0 }));
    return c;
  };
  sums.forEach((s, i) => s.lines.forEach((l) => {
    if (!l.spent) return;
    const c = cat(l.name);
    c.byMonth[i] += l.spent;
    c.total += l.spent;
  }));
  for (const s of before) for (const l of s.lines) if (l.spent) cat(l.name).lastYear += l.spent;
  for (const c of cats.values()) c.average = Math.round(c.byMonth.slice(0, gone).reduce((a, b) => a + b, 0) / counted);
  const income = sums.map((s) => s.income);
  const spent = sums.map((s) => s.spent);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const li = sum(before.map((s) => s.income));
  const ls = sum(before.map((s) => s.spent));
  return {
    span, gone, income, spent,
    totals: { income: sum(income), spent: sum(spent), kept: sum(income) - sum(spent) },
    lastYear: { income: li, spent: ls, kept: li - ls },
    categories: [...cats.values()].filter((c) => c.total || c.lastYear).sort((a, b) => b.total - a.total),
  };
}
