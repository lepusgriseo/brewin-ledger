// The ISA allowance: what's been paid into all your ISAs this tax year (6 April to 5 April), against
// limits kept as settings because the rules change. Money moved in from outside your ISAs counts;
// interest, growth and moves between ISAs don't, and taking money out doesn't give allowance back. Pure.

import { Account, findAccount } from "./ledger";
import { Row } from "./table";

export type IsaKind = "cash" | "stocks" | "lifetime";
export const ISA_KINDS: Record<IsaKind, string> = { cash: "Cash ISA", stocks: "Stocks and shares ISA", lifetime: "Lifetime ISA" };

/** The tax year a date falls in. */
export function taxYear(date: string): { from: string; to: string; label: string } {
  const y = Number(date.slice(0, 4));
  const start = date >= `${y}-04-06` ? y : y - 1;
  return { from: `${start}-04-06`, to: `${start + 1}-04-05`, label: `${start}/${String(start + 1).slice(2)}` };
}

/** An ISA's kind: as set, else stocks and shares when its worth is typed, else cash. A pot is its account's. */
export function isaKind(a: Account, accounts: Account[]): IsaKind | null {
  const top = a.potOf ? accounts.find((x) => x.name.toLowerCase() === a.potOf!.toLowerCase()) ?? a : a;
  if (top.group !== "ISA" || top.owner !== "me") return null;
  return top.isa ?? (top.typed ? "stocks" : "cash");
}

export interface IsaYear {
  from: string;
  to: string;
  label: string;
  total: number;
  byKind: Record<IsaKind, number>;
}
export function isaPaidIn(accounts: Account[], rows: Row[], today: string): IsaYear {
  const y = taxYear(today);
  const ix = new Map(accounts.map((a) => [a.name.toLowerCase(), a]));
  const out: IsaYear = { ...y, total: 0, byKind: { cash: 0, stocks: 0, lifetime: 0 } };
  for (const r of rows) {
    if (!r.to || r.date < y.from || r.date > y.to || r.amount <= 0) continue;
    const to = findAccount(ix, r.to);
    const from = findAccount(ix, r.account);
    const kind = to ? isaKind(to, accounts) : null;
    if (!kind || (from && isaKind(from, accounts))) continue;
    out.total += r.amount;
    out.byKind[kind] += r.amount;
  }
  return out;
}

export interface IsaLimits {
  /** Everything paid into ISAs in a tax year. */
  total: number;
  /** Cash ISAs, within the total. */
  cash: number;
  /** Lifetime ISAs, within the total. */
  lifetime: number;
}
/** What's over a limit, by name, for a warning. */
export function overLimits(y: IsaYear, l: IsaLimits): string[] {
  const out: string[] = [];
  if (y.total > l.total) out.push("all ISAs");
  if (y.byKind.cash > l.cash) out.push("cash ISAs");
  if (y.byKind.lifetime > l.lifetime) out.push("Lifetime ISAs");
  return out;
}
