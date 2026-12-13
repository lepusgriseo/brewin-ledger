// What the entries add up to: balances, a month's income and spending (yours, or the joint account's),
// net worth over time, and what the joint account owes you. Pure.
//
// The rules: a transfer between your own accounts is neither income nor spending. Money you pay into
// the joint account is your spending, under Joint, and what you buy for it isn't (it comes back when
// you settle up). A credit card purchase counts the day you buy. A refund makes its category smaller.

import type { Agreed } from "./reconcile";
import { addDays, addMonths, monthEnd, monthOf, monthsBetween } from "./dates";
import type { CardDays } from "./card";
import type { Rate } from "./interest";
import type { IsaKind } from "./isa";
import { Category, Row, mainOf, same } from "./table";

export type Owner = "me" | "joint" | "other";
export const OWNERS: Owner[] = ["me", "joint", "other"];
export const OWNER_LABEL: Record<Owner, string> = { me: "Mine", joint: "Joint", other: "Someone else's" };
export const GROUPS = ["Current", "Pot", "Savings", "ISA", "Credit card", "Loan", "Mortgage", "Investment", "Pension", "Person", "Credit at a service", "Other"];
/** Someone you've lent money to or borrowed from: what they owe you is its balance, a minus when you owe them. */
export const PERSON = "Person";
/** Money paid in ahead to a service, which its renewals come out of. */
export const CREDIT = "Credit at a service";

export interface Account {
  path: string;
  name: string;
  bank: string;
  group: string;
  owner: Owner;
  /** Pence at the opening date; null until it has been set up. */
  opening: number | null;
  openingDate: string | null;
  /** Interest a year, in percent. */
  rate: number;
  /** What a typed-value account was worth, oldest first (Premium Bonds, gold). Empty: balance comes from entries. */
  values: { date: string; amount: number }[];
  typed: boolean;
  /** Everyday money: the forecast's balance is these added up. */
  spendable: boolean;
  closed: boolean;
  /** When its balance was last checked against the bank. */
  checked: string | null;
  /** Statements agreed: each one's last day and closing balance. */
  agreed: Agreed[];
  /** The account this is a pot in. Its money is kept here, and the parent's own balance is what's in no pot. */
  potOf: string | null;
  /** A credit card's statement and payment days. */
  card?: CardDays | null;
  /** Past interest rates, oldest first; `rate` is the one now. */
  rates?: Rate[];
  /** A loan's monthly payment, when no regular transfer pays it. */
  payment?: number | null;
  /** Units held, for an account valued by price per unit. */
  units?: number | null;
  /** What was put in at the start, when the first value typed already had growth in it. */
  paidIn?: number | null;
  /** An ISA's kind, when it isn't the one guessed. */
  isa?: IsaKind | null;
  /** The banking licence it's under, when the brand shares one with another bank. */
  licence?: string | null;
  /** Precious metals: valued from the lots it holds, not from its entries (`balance: metals`). */
  metals?: boolean;
  /**
   * What it holds on a day, worked out elsewhere (a Metals account, from its lots). Its entries, such as
   * the move that paid for a lot, are left out: the lot is the record, so counting both would be twice.
   */
  held?: ((on: string) => number | null) | null;
}

export const JOINT = "Joint";
export const ADJUSTMENT = "Adjustment";
export const TRANSFER = "Transfer";
export const OTHERS = "Other people";
export const NO_CATEGORY = "No category";
/** A day with nothing spent, logged so it counts: an entry of nothing in this category. */
export const NO_SPEND = "Nothing spent";
export const isNoSpend = (r: { amount: number; category: string; to?: string | null }): boolean => r.amount === 0 && !r.to && same(r.category, NO_SPEND);
/** Whether anything was logged by hand that day, "nothing spent" included. */
export const loggedOn = (rows: Row[], date: string): boolean => rows.some((r) => r.date === date && !isPosted(r));

export type Accounts = Map<string, Account>;
export const accountIndex = (list: Account[]): Accounts => new Map(list.map((a) => [a.name.trim().toLowerCase(), a]));
export const findAccount = (ix: Accounts, name: string | null): Account | null => (name ? (ix.get(name.trim().toLowerCase()) ?? null) : null);

/** Whether an account has what it needs to show a balance. */
export const isSetUp = (a: Account): boolean => (a.held ? true : a.typed ? a.values.length > 0 : a.opening !== null && a.openingDate !== null);

/** An account's balance at the end of a day; null before it was set up. */
export function balance(a: Account, rows: Row[], on: string): number | null {
  if (a.held) return a.held(on);
  if (a.typed) {
    const v = [...a.values].reverse().find((x) => x.date <= on);
    // Like an opening balance: what it held before that day's entries. `startOf` sees to that.
    return v ? v.amount + moved(a, rows, v.date, on) : null;
  }
  if (a.opening === null || !a.openingDate || a.openingDate > on) return null;
  return a.opening + moved(a, rows, a.openingDate, on);
}
/** What an account's entries add up to, both dates included. */
export function moved(a: Account, rows: Row[], from: string, to: string): number {
  let sum = 0;
  for (const r of rows) {
    if (r.date < from || r.date > to) continue;
    if (same(r.account, a.name)) sum += r.to ? -r.amount : r.amount;
    if (r.to && same(r.to, a.name)) sum += r.amount;
  }
  return sum;
}
/** An account's own entries, newest first, each with what it held afterwards (null before it was set up). */
export function accountEntries(a: Account, rows: Row[]): { row: Row; change: number; after: number | null }[] {
  const mine = rows
    .filter((r) => same(r.account, a.name) || (r.to && same(r.to, a.name)))
    .sort((x, y) => x.date.localeCompare(y.date) || x.path.localeCompare(y.path) || x.line - y.line);
  const out: { row: Row; change: number; after: number | null }[] = [];
  let bal: number | null = null;
  let from = "";
  for (const r of mine) {
    const change = r.to && same(r.to, a.name) && !same(r.account, a.name) ? r.amount : r.to ? -r.amount : r.amount;
    if (a.typed) {
      // Each typed value is what it held before that day's entries.
      const v = [...a.values].reverse().find((x) => x.date <= r.date);
      if (v && v.date !== from) {
        bal = v.amount;
        from = v.date;
      }
    } else if (bal === null && a.opening !== null && a.openingDate && r.date >= a.openingDate) bal = a.opening;
    if (bal !== null) bal += change;
    out.push({ row: r, change, after: bal });
  }
  return out.reverse();
}

/**
 * What an account held before today's entries, from what it holds now. Entries already logged today are
 * in the figure you type, and ones logged later today aren't, so both come out right.
 */
export const startOf = (a: Account, now: number, rows: Row[], today: string): number => now - moved(a, rows, today, today);

// ── Pots ────────────────────────────────────────────────────────────────────

/**
 * Pots joined to their accounts: each takes its account's bank, group and owner, and its interest unless
 * it has its own. One that can't be joined stays an ordinary account, and `why` says what's wrong.
 */
export function joinPots(list: Account[]): { accounts: Account[]; why: { account: Account; why: string }[] } {
  const ix = accountIndex(list);
  const why: { account: Account; why: string }[] = [];
  const accounts = list.map((a) => {
    if (!a.potOf) return a;
    const p = findAccount(ix, a.potOf);
    if (p && !p.potOf) return { ...a, potOf: p.name, bank: p.bank, group: p.group, owner: p.owner, rate: a.rate || p.rate };
    why.push({ account: a, why: p ? `it's a pot in "${a.potOf}", which is a pot itself` : `it's a pot in "${a.potOf}", and there's no account called that` });
    return { ...a, potOf: null };
  });
  return { accounts, why };
}
/** An account's pots, by name. */
/** Name for accounts with no bank typed. */
export const NO_BANK = "No bank";

/**
 * Accounts put together by bank (as typed, ignoring case), banks A to Z with "No bank" last; inside one,
 * by kind in the order of GROUPS, then by name.
 */
export function byBank(accounts: Account[]): { bank: string; accounts: Account[] }[] {
  const out = new Map<string, { bank: string; accounts: Account[] }>();
  for (const a of accounts) {
    const bank = a.bank.trim() || NO_BANK;
    const k = bank === NO_BANK ? "" : bank.toLowerCase();
    const g = out.get(k) ?? { bank, accounts: [] };
    g.accounts.push(a);
    out.set(k, g);
  }
  const kind = (a: Account) => (GROUPS.indexOf(a.group) + GROUPS.length + 1) % (GROUPS.length + 1);
  for (const g of out.values()) g.accounts.sort((x, y) => kind(x) - kind(y) || x.name.localeCompare(y.name));
  return [...out.values()].sort((x, y) => (x.bank === NO_BANK ? 1 : 0) - (y.bank === NO_BANK ? 1 : 0) || x.bank.localeCompare(y.bank, undefined, { sensitivity: "base" }));
}

/** A list of accounts split where the kind changes, in the order given (byBank already sorts by kind). */
export function kindRuns(accounts: Account[]): { kind: string; accounts: Account[] }[] {
  const out: { kind: string; accounts: Account[] }[] = [];
  for (const a of accounts) {
    const last = out[out.length - 1];
    if (last && last.kind === a.group) last.accounts.push(a);
    else out.push({ kind: a.group, accounts: [a] });
  }
  return out;
}

export const potsOf = (a: Account, list: Iterable<Account>): Account[] => [...list].filter((x) => x.potOf && same(x.potOf, a.name)).sort((x, y) => x.name.localeCompare(y.name));
/** What its pots hold together. */
export const inPots = (a: Account, list: Iterable<Account>, rows: Row[], on: string): number => potsOf(a, list).reduce((s, p) => s + (balance(p, rows, on) ?? 0), 0);
/** An account with its pots: the figure the bank shows. */
export function whole(a: Account, list: Iterable<Account>, rows: Row[], on: string): number | null {
  const own = balance(a, rows, on);
  return own === null ? null : own + inPots(a, list, rows, on);
}
/** Whether an account can be split into pots. */
export const canSplit = (a: Account): boolean => !a.closed && !a.potOf && a.group !== "Credit card" && a.group !== CREDIT && !a.metals;

/** Your accounts added up; the joint account and other people's money aren't in it. */
export function netWorth(list: Account[], rows: Row[], on: string): number | null {
  let sum: number | null = null;
  for (const a of list) {
    if (a.owner !== "me") continue;
    const b = balance(a, rows, on);
    if (b !== null) sum = (sum ?? 0) + b;
  }
  return sum;
}

export interface WorthPoint {
  month: string;
  date: string;
  total: number;
}
/** Net worth at each month end since the first account was set up, then today. */
export function worthOverTime(list: Account[], rows: Row[], today: string, max = 24): WorthPoint[] {
  // A Metals account holds lots from before the Ledger began; it doesn't move where the chart starts.
  const starts = list.filter((a) => a.owner === "me" && isSetUp(a) && !a.held).map((a) => (a.typed ? a.values[0].date : a.openingDate!));
  if (!starts.length) return [];
  const now = monthOf(today);
  const first = monthOf(starts.sort()[0]);
  const back = Math.min(max - 1, Math.max(0, monthsBetween(first, now)));
  const out: WorthPoint[] = [];
  for (let i = back; i >= 0; i--) {
    const month = addMonths(now, -i);
    const date = i ? monthEnd(month) : today;
    const total = netWorth(list, rows, date);
    if (total !== null) out.push({ month, date, total });
  }
  return out;
}

// ── A month ─────────────────────────────────────────────────────────────────

export type Side = "mine" | "joint";

/** What one entry means for your figures, or the joint account's: pence of income, or of spending in a category. */
export interface Effect {
  kind: "income" | "spending" | "adjustment" | "none";
  category: string;
  amount: number;
}
const NONE: Effect = { kind: "none", category: "", amount: 0 };

export function effect(r: Row, side: Side, ix: Accounts, income: Set<string>): Effect {
  const from = findAccount(ix, r.account)?.owner ?? null;
  const to = r.to ? (findAccount(ix, r.to)?.owner ?? null) : null;
  const me: Owner = side === "mine" ? "me" : "joint";
  if (r.to) {
    if (from === to || r.for === "settle") return NONE;
    if (side === "mine") {
      const label = (o: Owner | null) => (o === "joint" ? JOINT : OTHERS);
      if (from === "me") return { kind: "spending", category: label(to), amount: r.amount };
      if (to === "me") return { kind: "spending", category: label(from), amount: -r.amount };
      return NONE;
    }
    if (to === "joint") return { kind: "income", category: from === "me" ? "Paid in by me" : "Paid in by others", amount: r.amount };
    // Money leaving the joint account that isn't paying you back for something: a smaller pay-in.
    if (from === "joint") return { kind: "income", category: to === "me" ? "Paid in by me" : "Paid in by others", amount: -r.amount };
    return NONE;
  }
  if (isNoSpend(r)) return NONE;
  const forJoint = from === "me" && (r.for === "joint" || r.for === "joint settled");
  if (side === "mine" ? from !== me || forJoint : from !== me && !forJoint) return NONE;
  const category = mainOf(r.category) || NO_CATEGORY;
  if (same(category, ADJUSTMENT)) return { kind: "adjustment", category: ADJUSTMENT, amount: r.amount };
  if (income.has(category.toLowerCase())) return { kind: "income", category, amount: r.amount };
  return { kind: "spending", category, amount: -r.amount };
}

export const incomeNames = (cats: Category[]): Set<string> => new Set(cats.filter((c) => c.kind === "income").map((c) => c.name.toLowerCase()));

export interface CategoryLine {
  name: string;
  spent: number;
  budget: number | null;
}
export interface MonthSummary {
  month: string;
  income: number;
  spent: number;
  /** Differences found by balance checks: shown on their own, in neither figure. */
  adjusted: number;
  incomeBy: { name: string; amount: number }[];
  lines: CategoryLine[];
  /** The budgets added up; null when none are set. */
  budget: number | null;
  /** Days with something logged by hand. */
  daysLogged: number;
}

export function monthSummary(month: string, side: Side, rows: Row[], ix: Accounts, cats: Category[]): MonthSummary {
  const income = incomeNames(cats);
  const spent = new Map<string, number>();
  const incomeBy = new Map<string, number>();
  const s: MonthSummary = { month, income: 0, spent: 0, adjusted: 0, incomeBy: [], lines: [], budget: null, daysLogged: 0 };
  const add = (m: Map<string, number>, k: string, v: number) => {
    const key = [...m.keys()].find((x) => same(x, k)) ?? k;
    m.set(key, (m.get(key) ?? 0) + v);
  };
  const days = new Set<string>();
  for (const r of rows) {
    if (monthOf(r.date) !== month) continue;
    const e = effect(r, side, ix, income);
    if (e.kind === "income") {
      s.income += e.amount;
      add(incomeBy, e.category, e.amount);
    } else if (e.kind === "spending") {
      s.spent += e.amount;
      add(spent, e.category, e.amount);
    } else if (e.kind === "adjustment") s.adjusted += e.amount;
    if ((e.kind !== "none" || (isNoSpend(r) && side === "mine")) && !isPosted(r)) days.add(r.date);
  }
  s.daysLogged = days.size;
  s.incomeBy = [...incomeBy].map(([name, amount]) => ({ name, amount }));
  const budgeted = cats.filter((c) => c.kind === "spending");
  for (const c of budgeted) {
    const key = [...spent.keys()].find((k) => same(k, c.name));
    const b = side === "mine" ? c.mine : c.joint;
    if (b !== null) s.budget = (s.budget ?? 0) + b;
    if (key !== undefined || b !== null) s.lines.push({ name: c.name, spent: key === undefined ? 0 : spent.get(key)!, budget: b });
    if (key !== undefined) spent.delete(key);
  }
  for (const [name, v] of spent) s.lines.push({ name, spent: v, budget: null });
  s.lines.sort((a, b) => b.spent - a.spent || (b.budget ?? 0) - (a.budget ?? 0) || a.name.localeCompare(b.name));
  return s;
}

/** Posted by a bill rather than typed. */
export const isPosted = (r: { id: string }): boolean => r.id.startsWith("bill-");

/** Income and spending for any run of days, for the reviews. */
export function rangeTotals(from: string, to: string, rows: Row[], ix: Accounts, cats: Category[]): { income: number; spent: number; daysLogged: number; days: number } {
  const income = incomeNames(cats);
  const out = { income: 0, spent: 0, daysLogged: 0, days: 0 };
  const days = new Set<string>();
  for (const r of rows) {
    if (r.date < from || r.date > to) continue;
    const e = effect(r, "mine", ix, income);
    if (e.kind === "income") out.income += e.amount;
    if (e.kind === "spending") out.spent += e.amount;
    if (!isPosted(r)) days.add(r.date);
  }
  for (let d = from; d <= to; d = addDays(d, 1)) out.days++;
  out.daysLogged = days.size;
  return out;
}

// ── Joint: what it owes you ─────────────────────────────────────────────────

/** What you bought for the joint account on your own cards and haven't been paid back for. */
export function toSettle(rows: Row[], ix: Accounts): { rows: Row[]; total: number } {
  const open = rows.filter((r) => !r.to && r.for === "joint" && findAccount(ix, r.account)?.owner === "me").sort((a, b) => a.date.localeCompare(b.date));
  return { rows: open, total: open.reduce((s, r) => s - r.amount, 0) };
}

// ── What's wrong ────────────────────────────────────────────────────────────

/** Entries the figures can't place: an account with no note. */
export function unknownAccounts(rows: Row[], ix: Accounts): { row: Row; name: string }[] {
  const out: { row: Row; name: string }[] = [];
  for (const row of rows) for (const name of [row.account, row.to]) if (name && !findAccount(ix, name)) out.push({ row, name });
  return out;
}
