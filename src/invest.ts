// Investments and pensions: units and the price per unit, what was paid in against how it has grown,
// and net worth split into what you can reach now, what's invested, pensions, and what's owed. Pure.

import { Account, PERSON, balance, moved, whole } from "./ledger";
import { isDebt } from "./loan";
import { Row } from "./table";

export const LOCKED_GROUPS = ["Pension"];
export const INVESTED_GROUPS = ["Investment"];

export interface Growth {
  /** The first value typed, plus money moved in since, less money taken out. */
  paidIn: number;
  now: number;
  growth: number;
  /** Growth as a share of what was paid in; null with nothing paid in. */
  pct: number | null;
}
/** For an account whose worth is typed in: how much of it is what you put in. */
export function growthOf(a: Account, rows: Row[], today: string): Growth | null {
  if (!a.typed || !a.values.length) return null;
  const now = balance(a, rows, today);
  if (now === null) return null;
  const first = a.values[0];
  const paidIn = (a.paidIn ?? first.amount) + moved(a, rows, first.date, today);
  const growth = now - paidIn;
  return { paidIn, now, growth, pct: paidIn > 0 ? Math.round((growth / paidIn) * 1000) / 10 : null };
}

/** Worth from units: the price per unit, in pence, times the units, rounded. */
export const fromUnits = (units: number, price: number): number => Math.round(units * price);

export interface WorthSplit {
  reach: number;
  invested: number;
  pensions: number;
  owed: number;
  /** Lent to people, less what you've borrowed from them. */
  lent: number;
}
/** Your accounts (not joint, not other people's) by how soon the money can be used. Pots count in their account. */
export function worthSplit(accounts: Account[], rows: Row[], today: string): WorthSplit {
  const s: WorthSplit = { reach: 0, invested: 0, pensions: 0, owed: 0, lent: 0 };
  for (const a of accounts) {
    if (a.owner !== "me" || a.potOf) continue;
    const v = whole(a, accounts, rows, today);
    if (v === null) continue;
    if (a.group === PERSON) s.lent += v;
    else if (isDebt(a.group) || v < 0) s.owed += v;
    else if (LOCKED_GROUPS.includes(a.group)) s.pensions += v;
    else if (INVESTED_GROUPS.includes(a.group)) s.invested += v;
    else s.reach += v;
  }
  return s;
}
