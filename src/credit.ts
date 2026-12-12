// Credit at a service: money paid in ahead to a service (a VPN, an email provider, an app store), which
// its renewals then come out of. Topped up with Move money; a renewal is a bill paid from it. Here: how
// far the credit goes, the first renewal it won't cover, and where a top-up usually comes from. Pure.

import { Account, CREDIT, balance } from "./ledger";
import { Bill, posting, upcoming } from "./bills";
import { addDays } from "./dates";
import { Entry, Row, same } from "./table";

export { CREDIT };
export const isCredit = (a: Pick<Account, "group"> | null | undefined): boolean => a?.group === CREDIT;

export interface CreditUse {
  date: string;
  bill: Bill;
  /** What it does to the credit: a minus for a renewal, a plus for a top-up. */
  change: number;
  /** The part of a renewal the credit pays. */
  covered: number;
  /** The part it can't: to be topped up, or paid some other way. */
  short: number;
  /** The credit after it, once any shortfall has been topped up. */
  after: number;
}

export interface CreditState {
  account: Account;
  now: number;
  uses: CreditUse[];
  /** The next renewal, covered or not. */
  next: CreditUse | null;
  /** The first renewal the credit won't fully cover. */
  firstShort: CreditUse | null;
  /** Renewals before the first short one (or all of them, when none is). */
  covers: number;
}

/** What an entry does to this account's balance. */
const change = (e: Pick<Entry, "account" | "to" | "amount">, a: Account): number =>
  (same(e.account, a.name) ? (e.to ? -e.amount : e.amount) : 0) + (e.to && same(e.to, a.name) ? e.amount : 0);

/**
 * One credit account's renewals and top-ups from today until `to`, in date order. Bills already due and
 * not posted count first. After a shortfall the credit is taken as topped up to exactly enough, so the
 * renewals after it are judged on their own.
 */
export function creditState(a: Account, rows: Row[], bills: Bill[], today: string, to = addDays(today, 400)): CreditState {
  const now = balance(a, rows, today) ?? 0;
  const uses: CreditUse[] = [];
  let credit = now;
  for (const u of upcoming(bills, today, to)) {
    const c = change(posting(u.bill, u.date), a);
    if (!c) continue;
    const covered = c < 0 ? Math.min(Math.max(0, credit), -c) : 0;
    const short = c < 0 ? -c - covered : 0;
    credit = c < 0 ? Math.max(0, credit) - covered : credit + c;
    uses.push({ date: u.date, bill: u.bill, change: c, covered, short, after: credit });
  }
  const renewals = uses.filter((u) => u.change < 0);
  const firstShort = renewals.find((u) => u.short > 0) ?? null;
  return { account: a, now, uses, next: renewals[0] ?? null, firstShort, covers: firstShort ? renewals.indexOf(firstShort) : renewals.length };
}

/** Your open credit accounts (and joint ones), each with how far its credit goes. */
export function creditStates(accounts: Account[], rows: Row[], bills: Bill[], today: string, to?: string): CreditState[] {
  return accounts.filter((a) => isCredit(a) && !a.closed && !a.potOf && a.owner !== "other").map((a) => creditState(a, rows, bills, today, to));
}

/** Credit that won't cover a renewal within `days` (and one already due): what to warn about. */
export const creditRunningOut = (states: CreditState[], today: string, days = 31): CreditState[] =>
  states.filter((s) => s.firstShort && s.firstShort.date <= addDays(today, days)).sort((x, y) => x.firstShort!.date.localeCompare(y.firstShort!.date));

/**
 * Where a top-up comes from: the account the last one came from, if it's still open; else the everyday
 * account with the most in it.
 */
export function topUpFrom(a: Account, accounts: Account[], rows: Row[], today: string): Account | null {
  const open = accounts.filter((x) => x !== a && !x.closed && !isCredit(x) && x.owner !== "other");
  const last = [...rows].filter((r) => r.to && same(r.to, a.name)).sort((x, y) => y.date.localeCompare(x.date))[0];
  const was = last ? open.find((x) => same(x.name, last.account)) : undefined;
  if (was) return was;
  const everyday = open.filter((x) => x.spendable && !x.potOf && x.owner === a.owner).map((x) => ({ x, has: balance(x, rows, today) ?? 0 }));
  return everyday.sort((p, q) => q.has - p.has)[0]?.x ?? null;
}

/**
 * For the months ahead: on which days money has to come out of everyday accounts for a credit account,
 * because a renewal is more than the credit holds. Keyed by date.
 */
export function topUpsNeeded(states: CreditState[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of states) for (const u of s.uses) if (u.short) out.set(u.date, (out.get(u.date) ?? 0) + u.short);
  return out;
}
