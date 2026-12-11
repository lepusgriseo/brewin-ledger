// Entries added while the Ledger is locked: what they hold, and where they go once it's opened. Pure.

import { Account, Accounts, TRANSFER, findAccount } from "./ledger";
import { Entry, Row, same } from "./table";
import { Payee, exact } from "./payees";
import { isISO } from "./dates";
import { isCoded } from "./receipts";

export interface Sealed {
  date: string;
  /** Pence: minus is money out. */
  amount: number;
  what: string;
  joint: boolean;
  note: string;
  id: string;
  /** Moved between accounts, named as they were typed: the Ledger's own list can't be shown while locked. */
  move?: { from: string; to: string };
  /** Its receipts, already saved and encrypted. */
  receipts?: string[];
}

/**
 * How it's saved. A move keeps its amount inside `move`, so version 1.1, which doesn't know about moves,
 * leaves it waiting instead of filing it as money received. One with receipts does the same inside `with`,
 * so a version before 1.4 doesn't file it without them.
 */
export function sealedText(s: Sealed): string {
  const { amount, move, receipts, ...rest } = s;
  if (receipts?.length) return JSON.stringify({ ...rest, ...(move ? { move } : {}), with: { amount, receipts } });
  return JSON.stringify(move ? { ...rest, move: { ...move, amount } } : { ...rest, amount });
}
export function readSealed(json: string | null): Sealed | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as Partial<Sealed> & { move?: { amount?: number }; with?: { amount?: number; receipts?: unknown } };
    if (v.with) v.amount = v.with.amount;
    else if (v.move) v.amount = v.move.amount;
    const receipts = Array.isArray(v.with?.receipts) ? v.with.receipts.filter((x): x is string => typeof x === "string" && isCoded(x)) : [];
    const ok = typeof v.date === "string" && isISO(v.date) && Number.isSafeInteger(v.amount) && typeof v.what === "string" && typeof v.id === "string" && !!v.id;
    return ok ? { date: v.date!, amount: v.amount!, what: v.what!, joint: v.joint === true, note: typeof v.note === "string" ? v.note : "", id: v.id!, ...(v.move ? { move: { from: String(v.move.from ?? ""), to: String(v.move.to ?? "") } } : {}), ...(receipts.length ? { receipts } : {}) } : null;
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
    ...(s.receipts ? { receipts: s.receipts } : {}),
  };
}

/** The one account a typed name means: its name, or the only one with words starting like those. */
export function matchAccount(typed: string, accounts: Account[]): string | null {
  const open = accounts.filter((a) => !a.closed);
  const words = typed.toLowerCase().split(/[^\p{L}\p{N}&]+/u).filter(Boolean);
  if (!words.length) return null;
  const exactly = open.find((a) => same(a.name, typed));
  if (exactly) return exactly.name;
  const fits = (name: (a: Account) => string) =>
    open.filter((a) => {
      const parts = name(a).toLowerCase().split(/[^\p{L}\p{N}&]+/u);
      return words.every((w) => parts.some((p) => p.startsWith(w)));
    });
  let has = fits((a) => a.name);
  // "isa cigars": a pot by its account's name as well.
  if (!has.length) has = fits((a) => `${a.potOf ?? ""} ${a.name}`);
  return has.length === 1 ? has[0].name : null;
}
/** A move added while locked, once both accounts are certain; otherwise what's known, for you to finish. */
export function placeMove(s: Sealed, accounts: Account[]): { entry: Entry | null; from: string | null; to: string | null } {
  const from = matchAccount(s.move?.from ?? "", accounts);
  const to = matchAccount(s.move?.to ?? "", accounts);
  if (!from || !to || same(from, to)) return { entry: null, from, to: from && to ? null : to };
  return { from, to, entry: { date: s.date, amount: Math.abs(s.amount), what: s.what || `To ${to}`, category: TRANSFER, account: from, to, for: "", note: s.note, id: s.id, ...(s.receipts ? { receipts: s.receipts } : {}) } };
}
