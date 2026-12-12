// Interest: the rate an account had on any day (past rates are kept when it changes), and what your
// savings will earn over the months ahead, with the regular transfers into them. Pure.

import { Account, CREDIT, PERSON, balance, potsOf } from "./ledger";
import { Bill, monthly } from "./bills";
import { grow } from "./goals";
import { Row, same } from "./table";

export interface Rate {
  date: string;
  rate: number;
}

/** The rate on a day: the last change on or before it, else the one it has now. */
export function rateOn(a: Account, date: string): number {
  const r = [...(a.rates ?? [])].reverse().find((x) => x.date <= date);
  return r ? r.rate : a.rate;
}

/** The history after a change on `today`: a first entry for the old rate if there wasn't one, then the new. */
export function withRate(a: Pick<Account, "rate" | "rates" | "openingDate">, next: number, today: string): Rate[] {
  const past = [...(a.rates ?? [])];
  if (next === a.rate) return past;
  if (!past.length && a.rate) past.push({ date: a.openingDate && a.openingDate < today ? a.openingDate : today, rate: a.rate });
  return [...past.filter((r) => r.date !== today), { date: today, rate: next }].sort((x, y) => x.date.localeCompare(y.date));
}

export interface SavingsAhead {
  account: Account;
  now: number;
  rate: number;
  /** Regular transfers in, less out, a month. */
  perMonth: number;
  /** Interest over the months ahead. */
  interest: number;
  /** The balance at the end of them. */
  then: number;
}

/** Your savings (not everyday money), each with what it earns over `months`. Pots count on their own. */
export function savingsAhead(accounts: Account[], rows: Row[], bills: Bill[], today: string, months = 12): SavingsAhead[] {
  const out: SavingsAhead[] = [];
  for (const a of accounts) {
    // Credit at a service and what someone owes you aren't savings.
    if (a.closed || a.typed || a.spendable || a.owner !== "me" || ["Credit card", PERSON, CREDIT].includes(a.group)) continue;
    const now = balance(a, rows, today);
    if (now === null || (now <= 0 && !potsOf(a, accounts).length)) continue;
    let perMonth = 0;
    for (const b of bills) {
      if (!b.active || b.kind !== "transfer") continue;
      if (b.to && same(b.to, a.name)) perMonth += monthly(b);
      if (same(b.account, a.name)) perMonth -= monthly(b);
    }
    const rate = a.rate;
    const then = grow(now, perMonth, rate, months);
    out.push({ account: a, now, rate, perMonth, interest: then - now - perMonth * months, then });
  }
  return out.sort((x, y) => y.now - x.now);
}
