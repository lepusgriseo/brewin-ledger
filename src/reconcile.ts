// Reconciling: ticking entries off against a statement. Once they add up to what the statement says, the
// statement is agreed, and changing anything dated on or before it asks first. Pure.

import { Account, Accounts, findAccount, potsOf, whole } from "./ledger";
import { addDays } from "./dates";
import { Row, same } from "./table";
import { toPence } from "./money";

export interface Agreed {
  /** The statement's last day. */
  date: string;
  /** What it said the account held then, pots included. */
  balance: number;
}
/** From the account's `agreed` property: "2026-11-30 1234.56", one per statement. */
export function readAgreed(v: unknown): Agreed[] {
  const list = Array.isArray(v) ? v : v ? [v] : [];
  return list
    .map((x) => /^(\d{4}-\d{2}-\d{2})\s+(-?[\d.,]+)$/.exec(String(x).trim()))
    .flatMap((m) => {
      const b = m ? toPence(m[2]) : null;
      return m && b !== null ? [{ date: m[1], balance: b }] : [];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}
export const lastAgreed = (list: Agreed[]): Agreed | null => list[list.length - 1] ?? null;

/** The account an entry's statement comes from: a pot's is its account's. */
const top = (ix: Accounts, name: string | null): Account | null => {
  const a = findAccount(ix, name);
  return a?.potOf ? (findAccount(ix, a.potOf) ?? a) : a;
};
/** The agreed statement an entry falls in, if any: on or before the last agreed day of either account. */
export function agreedFor(r: { date: string; account: string; to: string | null }, ix: Accounts, agreed: (a: Account) => Agreed[]): { account: string; date: string } | null {
  for (const name of [r.account, r.to]) {
    const a = top(ix, name);
    const last = a ? lastAgreed(agreed(a)) : null;
    if (a && last && r.date <= last.date) return { account: a.name, date: last.date };
  }
  return null;
}

export interface StatementLine {
  row: Row;
  /** What it did to the account, pots included. */
  change: number;
}
/**
 * The entries a statement would show for an account and its pots, between two days. Moves between the
 * account and its own pots stay inside the bank, so they're left out.
 */
export function statementLines(a: Account, list: Account[], rows: Row[], from: string, to: string): StatementLine[] {
  const group = [a, ...potsOf(a, list)];
  const inside = (n: string | null) => !!n && group.some((g) => same(g.name, n));
  return rows
    .filter((r) => r.date >= from && r.date <= to && (inside(r.account) || inside(r.to)) && !(inside(r.account) && inside(r.to)))
    .sort((x, y) => x.date.localeCompare(y.date) || x.line - y.line)
    .map((row) => ({ row, change: row.to ? (inside(row.to) ? row.amount : -row.amount) : row.amount }));
}

/** Where a new statement starts: the day after the last one agreed, else the account's first day. */
export function statementStart(a: Account, agreed: Agreed[], rows: Row[]): string {
  const last = lastAgreed(agreed);
  if (last) return addDays(last.date, 1);
  const own = rows.filter((r) => same(r.account, a.name) || (!!r.to && same(r.to, a.name))).map((r) => r.date).sort()[0];
  return [a.openingDate, own].filter((x): x is string => !!x).sort()[0] ?? "0000-01-01";
}
/** What it held before the statement starts: the last agreed balance, else what the entries say. */
export function openingFor(a: Account, list: Account[], agreed: Agreed[], rows: Row[], from: string): number | null {
  const last = lastAgreed(agreed);
  return last ? last.balance : whole(a, list, rows, addDays(from, -1)) ?? (a.opening ?? null);
}
