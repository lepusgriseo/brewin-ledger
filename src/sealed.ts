// Entries added while the Ledger is locked: what they hold, and where they go once it's opened. Pure.

import { Account, Accounts, findAccount } from "./ledger";
import { Entry, Row } from "./table";
import { Payee, exact } from "./payees";
import { isISO } from "./dates";

export interface Sealed {
  date: string;
  /** Pence: minus is money out. */
  amount: number;
  what: string;
  joint: boolean;
  note: string;
  id: string;
}

export function readSealed(json: string | null): Sealed | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as Partial<Sealed>;
    const ok = typeof v.date === "string" && isISO(v.date) && Number.isSafeInteger(v.amount) && typeof v.what === "string" && typeof v.id === "string" && !!v.id;
    return ok ? { date: v.date!, amount: v.amount!, what: v.what!, joint: v.joint === true, note: typeof v.note === "string" ? v.note : "", id: v.id! } : null;
  } catch {
    return null;
  }
}

/** In an entry's note: its account or category was a guess, for you to check. */
const SORT = "to sort";
export const isToSort = (note: string): boolean => note === SORT || note.startsWith(`${SORT}: `);
export const withoutSort = (note: string): string => (isToSort(note) ? note.slice(SORT.length).replace(/^: /, "") : note);

/** The account last used by hand, else the first everyday one. */
export function usualAccount(rows: Row[], ix: Accounts, accounts: Account[]): string {
  const hand = rows.filter((r) => !r.id.startsWith("bill-") && !r.to && findAccount(ix, r.account)?.owner === "me");
  const last = hand.reduce<Row | null>((a, r) => (!a || r.date >= a.date ? r : a), null);
  const mine = accounts.filter((a) => a.owner === "me" && !a.closed);
  return last?.account ?? (mine.find((a) => a.spendable) ?? mine[0] ?? accounts[0])?.name ?? "";
}

/** The entry it becomes: filled in like the last one by that name, or marked to sort when that's a guess. */
export function place(s: Sealed, payees: Payee[], usual: string): Entry {
  const p = exact(payees, s.what);
  const known = p && !p.to && p.income === s.amount > 0 && p.joint === s.joint ? p : null;
  const guess = known ?? (p && !p.to && p.income === s.amount > 0 ? p : null);
  return {
    date: s.date,
    amount: s.amount,
    what: guess?.what ?? s.what,
    category: guess?.category ?? "",
    account: guess?.account ?? usual,
    to: null,
    for: s.joint ? "joint" : "",
    note: known ? s.note : s.note ? `${SORT}: ${s.note}` : SORT,
    id: s.id,
  };
}
