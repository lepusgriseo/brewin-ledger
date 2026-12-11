// Spending that comes round on its own rhythm, logged by hand each time: offered as a bill, so it posts
// itself. One you say isn't a bill is kept in Budget.md under "Not bills" and not offered again. Pure.

import { Bill, Every, slug } from "./bills";
import { isNoSpend, isPosted } from "./ledger";
import { addDays, daysBetween } from "./dates";
import { Row, insertAfter, joinRow, readTable, same } from "./table";

export interface Repeat {
  what: string;
  every: Every;
  /** The latest one, which the bill is made from. */
  last: Row;
  count: number;
}

const RHYTHMS: { every: Every; min: number; max: number }[] = [
  { every: { n: 1, unit: "week" }, min: 6, max: 8 },
  { every: { n: 2, unit: "week" }, min: 13, max: 15 },
  { every: { n: 1, unit: "month" }, min: 26, max: 35 },
];

/** Names logged by hand at least three times, a steady gap apart, for about the same amount. */
export function findRepeats(rows: Row[], bills: Bill[], notBills: string[], today: string): Repeat[] {
  const from = addDays(today, -200);
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    if (r.date < from || r.date > today || r.to || r.amount >= 0 || isPosted(r) || isNoSpend(r) || !r.what.trim()) continue;
    const k = r.what.trim().toLowerCase();
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const out: Repeat[] = [];
  for (const [k, list] of groups) {
    if (list.length < 3) continue;
    if (bills.some((b) => same(b.name, k) || b.key === slug(k)) || notBills.some((n) => same(n, k))) continue;
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date)).slice(-6);
    const gaps = sorted.slice(1).map((r, i) => daysBetween(sorted[i].date, r.date));
    const rhythm = RHYTHMS.find((x) => gaps.every((g) => g >= x.min && g <= x.max));
    if (!rhythm) continue;
    const amounts = sorted.map((r) => -r.amount).sort((a, b) => a - b);
    const mid = amounts[Math.floor(amounts.length / 2)];
    if (amounts.some((a) => Math.abs(a - mid) > mid * 0.1)) continue;
    const last = sorted[sorted.length - 1];
    // Long gone: not coming round any more.
    if (daysBetween(last.date, today) > rhythm.max * 1.5) continue;
    out.push({ what: last.what, every: rhythm.every, last, count: list.length });
  }
  return out.sort((a, b) => b.count - a.count || a.what.localeCompare(b.what));
}

const NEED = ["not a bill"];
const HEAD = "## Not bills";
const WORDS = "Spending that comes round often but isn't a bill, so it isn't offered as one.";
export const readNotBills = (text: string): string[] => (readTable(text, NEED)?.rows ?? []).map((r) => r.cells["not a bill"] ?? "").filter(Boolean);
export function addNotBill(text: string, what: string): string {
  if (readNotBills(text).some((n) => same(n, what))) return text;
  const t = readTable(text, NEED);
  return t ? insertAfter(text, t.lastLine, joinRow([what])) : `${text.replace(/\s*$/, "")}\n\n${HEAD}\n\n${WORDS}\n\n${joinRow(["Not a bill"])}\n| --- |\n${joinRow([what])}\n`;
}
