// A month in review: in, out and kept, against the month before; the categories that changed most against
// the three months before; the biggest costs; and regular payments that cost more than last time.
// Worked out each time it's opened. Nothing is saved. Pure.

import { Accounts, Side, effect, incomeNames, monthSummary } from "./ledger";
import { addMonths, monthOf } from "./dates";
import { Category, Row, same } from "./table";

export interface Change { name: string; now: number; usual: number }
export interface Rise { what: string; date: string; was: number; now: number }
export interface MonthReview {
  month: string;
  income: number;
  spent: number;
  kept: number;
  /** Kept as a share of income, 0–100; null without income. */
  rate: number | null;
  before: { income: number; spent: number; kept: number; rate: number | null };
  /** Up the most first, then down the most; each moved by at least MIN_CHANGE and a fifth. */
  changes: Change[];
  biggest: Row[];
  rises: Rise[];
  daysLogged: number;
}

const MIN_CHANGE = 2000;
const rateOf = (income: number, kept: number): number | null => (income > 0 ? Math.round((kept / income) * 100) : null);

export function monthReview(month: string, side: Side, rows: Row[], ix: Accounts, catsAt: (m: string) => Category[]): MonthReview {
  const s = monthSummary(month, side, rows, ix, catsAt(month));
  const prev = monthSummary(addMonths(month, -1), side, rows, ix, catsAt(addMonths(month, -1)));
  const kept = s.income - s.spent;
  const pk = prev.income - prev.spent;

  // Against the three months before, from the first month anything was logged.
  const first = rows.reduce<string | null>((m, r) => (!m || r.date < m ? r.date : m), null);
  const earlier = [1, 2, 3].map((n) => addMonths(month, -n)).filter((m) => first && m >= monthOf(first));
  const usual = new Map<string, { name: string; sum: number }>();
  for (const m of earlier) for (const l of monthSummary(m, side, rows, ix, catsAt(m)).lines) {
    const k = l.name.toLowerCase();
    usual.set(k, { name: l.name, sum: (usual.get(k)?.sum ?? 0) + l.spent });
  }
  const changes: Change[] = [];
  if (earlier.length) {
    const names = new Map<string, string>([...usual].map(([k, v]) => [k, v.name]));
    for (const l of s.lines) names.set(l.name.toLowerCase(), l.name);
    for (const [k, name] of names) {
      const now = s.lines.find((l) => l.name.toLowerCase() === k)?.spent ?? 0;
      const u = Math.round((usual.get(k)?.sum ?? 0) / earlier.length);
      const diff = Math.abs(now - u);
      if (diff >= MIN_CHANGE && diff >= u / 5) changes.push({ name, now, usual: u });
    }
  }
  const up = changes.filter((c) => c.now > c.usual).sort((a, b) => b.now - b.usual - (a.now - a.usual)).slice(0, 3);
  const down = changes.filter((c) => c.now < c.usual).sort((a, b) => a.now - a.usual - (b.now - b.usual)).slice(0, 3);

  const income = incomeNames(catsAt(month));
  const inMonth = rows.filter((r) => monthOf(r.date) === month);
  const biggest = inMonth
    .filter((r) => effect(r, side, ix, income).kind === "spending")
    .sort((a, b) => a.amount - b.amount)
    .slice(0, 5);

  // A regular payment: the two before this one were the same amount, give or take 2%. A rise is 2% and 50p more, up to half again.
  const rises: Rise[] = [];
  const seen = new Set<string>();
  for (const r of inMonth.filter((x) => x.amount < 0 && !x.to && x.what.trim())) {
    const key = r.what.trim().toLowerCase();
    if (seen.has(key)) continue;
    const past = rows.filter((x) => x.date < `${month}-01` && x.amount < 0 && !x.to && same(x.what.trim(), r.what.trim())).sort((a, b) => b.date.localeCompare(a.date));
    if (past.length < 2) continue;
    const [a, b] = [-past[0].amount, -past[1].amount];
    if (Math.abs(a - b) > Math.max(a, b) * 0.02) continue;
    const now = -r.amount;
    // More than half again is a different purchase, not a price rise.
    if (now >= a * 1.02 && now - a >= 50 && now <= a * 1.5) {
      rises.push({ what: r.what.trim(), date: r.date, was: a, now });
      seen.add(key);
    }
  }

  return {
    month, income: s.income, spent: s.spent, kept, rate: rateOf(s.income, kept),
    before: { income: prev.income, spent: prev.spent, kept: pk, rate: rateOf(prev.income, pk) },
    changes: [...up, ...down], biggest, rises, daysLogged: s.daysLogged,
  };
}
