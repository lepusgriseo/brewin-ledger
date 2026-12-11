// Quick add's memory: names you've typed before, with the category, account and side they last had. Pure.

import { Row, same } from "./table";
import { NO_SPEND, isPosted } from "./ledger";

export interface Payee {
  what: string;
  category: string;
  account: string;
  to: string | null;
  joint: boolean;
  income: boolean;
  uses: number;
  last: string;
}

export function payees(rows: Row[]): Payee[] {
  const m = new Map<string, Payee>();
  for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    const k = r.what.trim().toLowerCase();
    // Bills, balance checks and settling up aren't things you type again.
    if (!k || isPosted(r) || r.for === "settle" || same(r.category, "Adjustment") || same(r.category, NO_SPEND)) continue;
    m.set(k, { what: r.what.trim(), category: r.category, account: r.account, to: r.to, joint: r.for === "joint" || r.for === "joint settled", income: !r.to && r.amount > 0, uses: (m.get(k)?.uses ?? 0) + 1, last: r.date });
  }
  return [...m.values()];
}

/** Names that fit what's typed: ones starting with it first, then the most used lately. */
export function suggest(all: Payee[], typed: string, today: string, max = 6): Payee[] {
  const q = typed.trim().toLowerCase();
  const age = (p: Payee) => Math.max(0, (Date.parse(today) - Date.parse(p.last)) / 86400000);
  const score = (p: Payee) => p.uses / (1 + age(p) / 30);
  const rank = (p: Payee) => (!q ? 0 : p.what.toLowerCase().startsWith(q) ? 0 : 1);
  return all
    .filter((p) => !q || p.what.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) || p.what.toLowerCase().includes(q))
    .sort((a, b) => rank(a) - rank(b) || score(b) - score(a))
    .slice(0, max);
}
export const exact = (all: Payee[], typed: string): Payee | null => all.find((p) => same(p.what, typed)) ?? null;

export interface Favourite extends Payee {
  /** Pence, minus: what it usually costs. */
  amount: number;
}
/**
 * Things bought often for the same amount: three times or more in the last 90 days, the same amount at
 * least three of the last five times. One tap logs one.
 */
export function favourites(rows: Row[], all: Payee[], today: string, max = 4): Favourite[] {
  const since = new Date(Date.parse(today) - 90 * 86400000).toISOString().slice(0, 10);
  const by = new Map<string, Row[]>();
  for (const r of rows) {
    if (r.date < since || r.date > today || r.to || r.amount >= 0 || isPosted(r) || r.for === "settle") continue;
    const k = r.what.trim().toLowerCase();
    if (k) by.set(k, [...(by.get(k) ?? []), r]);
  }
  const out: (Favourite & { n: number })[] = [];
  for (const [k, list] of by) {
    if (list.length < 3) continue;
    const last = [...list].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
    const counts = new Map<number, number>();
    for (const r of last) counts.set(r.amount, (counts.get(r.amount) ?? 0) + 1);
    const [amount, n] = [...counts].sort((a, b) => b[1] - a[1])[0];
    const p = all.find((x) => x.what.toLowerCase() === k);
    if (n >= 3 && p && !p.to && !p.income) out.push({ ...p, amount, n: list.length });
  }
  return out.sort((a, b) => b.n - a.n || a.what.localeCompare(b.what)).slice(0, max).map(({ n: _, ...f }) => f);
}
