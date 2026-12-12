// An account that will run short before pay day: today's balance, the bills, pay and transfers still to
// come in and out of it, and the spending it usually sees on an ordinary day. Pure.

import { Account, CREDIT, PERSON, balance, isNoSpend, isPosted, potsOf, whole } from "./ledger";
import { Bill, posting, upcoming } from "./bills";
import { addDays, daysBetween } from "./dates";
import { Entry, Row, same } from "./table";

export interface Shortfall {
  account: Account;
  /** The lowest it gets: below zero. */
  low: number;
  on: string;
  /** The next pay into it, if there's one coming. */
  payDay: string | null;
  /** What its pots hold, which could cover it. */
  inPots: number;
  /** Ordinary spending a day counted in. */
  perDay: number;
}

/** What an entry does to this account's own balance (not its pots). */
const ownChange = (e: Pick<Entry, "account" | "to" | "amount">, a: Account): number => (same(e.account, a.name) ? (e.to ? -e.amount : e.amount) : 0) + (e.to && same(e.to, a.name) ? e.amount : 0);

/**
 * Spending a day from this account on an ordinary week: the middle one of the last eight, so one big
 * purchase doesn't make every day look like it. Bills and transfers are left out.
 */
export function usualPerDay(a: Account, rows: Row[], today: string): number {
  const weeks = [0, 0, 0, 0, 0, 0, 0, 0];
  const from = addDays(today, -55);
  for (const r of rows) {
    if (r.date < from || r.date > today || r.to || isPosted(r) || isNoSpend(r) || r.amount >= 0 || !same(r.account, a.name)) continue;
    weeks[Math.min(7, Math.floor(daysBetween(from, r.date) / 7))] -= r.amount;
  }
  const w = weeks.sort((x, y) => x - y);
  return Math.round((w[3] + w[4]) / 2 / 7);
}

/** Where to move money from: its own pots first, then your other accounts with the most in them. */
export function coverFrom(s: Shortfall, accounts: Account[], rows: Row[], today: string): Account | null {
  const need = -s.low;
  const pots = potsOf(s.account, accounts).map((p) => ({ a: p, has: balance(p, rows, today) ?? 0 }));
  const others = accounts
    .filter((a) => a !== s.account && !a.closed && !a.potOf && !a.typed && a.owner === s.account.owner && a.group !== "Credit card" && a.group !== CREDIT && a.group !== PERSON)
    .map((a) => ({ a, has: balance(a, rows, today) ?? 0 }));
  const pick = [...pots.sort((x, y) => y.has - x.has), ...others.sort((x, y) => y.has - x.has)].find((x) => x.has >= need) ?? null;
  return pick?.a ?? null;
}

/** Accounts you spend from that dip below zero before pay comes in (or within `days` when none does). */
export function shortfalls(accounts: Account[], rows: Row[], bills: Bill[], today: string, days = 35, cards: { from: string | null; date: string; amount: number }[] = []): Shortfall[] {
  const out: Shortfall[] = [];
  const live = bills.filter((b) => b.active);
  for (const a of accounts) {
    if (a.closed || a.potOf || a.typed || !a.spendable || a.owner === "other" || a.group === "Credit card") continue;
    const now = balance(a, rows, today);
    if (now === null) continue;
    const coming = upcoming(live, today, addDays(today, days)).filter((u) => u.date > today);
    const pay = coming.find((u) => u.bill.kind === "income" && same(u.bill.account, a.name));
    const until = pay ? pay.date : addDays(today, days);
    const perDay = usualPerDay(a, rows, today);
    let run = now;
    let low = now;
    let on = today;
    const span = daysBetween(today, until);
    for (let n = 1; n <= span; n++) {
      const d = addDays(today, n);
      // Pay day itself: the bills of that day count, the pay too, so the low is the day before.
      if (d === until && pay) break;
      run -= perDay;
      for (const u of coming.filter((x) => x.date === d)) run += ownChange(posting(u.bill, d), a);
      // Paying a card off comes out of the account that pays it.
      for (const c of cards.filter((x) => x.date === d && !!x.from && same(x.from, a.name))) run -= c.amount;
      if (run < low) {
        low = run;
        on = d;
      }
    }
    if (low < 0) out.push({ account: a, low, on, payDay: pay?.date ?? null, inPots: (whole(a, accounts, rows, today) ?? now) - now, perDay });
  }
  return out.sort((x, y) => x.on.localeCompare(y.on));
}

export const potsCover = (s: Shortfall, accounts: Account[]): boolean => potsOf(s.account, accounts).length > 0 && s.inPots >= -s.low;
