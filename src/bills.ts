// Bills, pay and regular transfers: when each falls, which are due to be posted, what's still to
// come, and price changes. A bill keeps its day of the month, and uses the last day of a month too
// short to have it. Pure.

import { addDays, addMonths, dayIn, isISO, monthOf, monthsBetween, weekday } from "./dates";
import { Entry, Row } from "./table";

export type BillKind = "bill" | "income" | "transfer";
export const BILL_KIND_LABEL: Record<BillKind, string> = { bill: "Bill", income: "Income", transfer: "Transfer" };

export type Unit = "day" | "week" | "month" | "year";
export interface Every {
  n: number;
  unit: Unit;
}

export interface Bill {
  path: string;
  name: string;
  kind: BillKind;
  /** Pence, positive. */
  amount: number;
  every: Every;
  /** The first time it falls; later ones keep its day. */
  starts: string;
  ends: string | null;
  /** Where a weekend date moves to. */
  weekend: "" | "before" | "after";
  account: string;
  to: string | null;
  category: string;
  forJoint: boolean;
  /** The amount changes each time, so each posting asks to be checked. */
  varies: boolean;
  active: boolean;
  lastPosted: string | null;
  /** Marks its postings, whatever the note is called now. */
  key: string;
  /** A subscription's own note. */
  details: string | null;
  /** The pot (or account) money is put by in for it. */
  setAside?: string | null;
  /** When a contract or free trial ends, and it renews or starts charging. */
  renews?: string | null;
  trial?: boolean;
}

/** "month", "3 months", "2 weeks", "year", "monthly"; null when it isn't a rhythm. */
export function parseEvery(v: unknown): Every | null {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  const word: Record<string, Every> = {
    daily: { n: 1, unit: "day" }, weekly: { n: 1, unit: "week" }, fortnightly: { n: 2, unit: "week" },
    monthly: { n: 1, unit: "month" }, quarterly: { n: 3, unit: "month" }, yearly: { n: 1, unit: "year" }, annually: { n: 1, unit: "year" },
  };
  if (word[s]) return word[s];
  const m = /^(?:(\d{1,3})\s+)?(day|week|month|year)s?$/.exec(s);
  if (!m) return null;
  const n = m[1] ? Number(m[1]) : 1;
  return n > 0 ? { n, unit: m[2] as Unit } : null;
}
export const everyText = (e: Every): string => (e.n === 1 ? e.unit : `${e.n} ${e.unit}s`);
export const everyLabel = (e: Every): string =>
  e.n === 1 ? { day: "Daily", week: "Weekly", month: "Monthly", year: "Yearly" }[e.unit] : e.n === 3 && e.unit === "month" ? "Quarterly" : `Every ${e.n} ${e.unit}s`;

/** The rhythms offered to pick from. */
export const RHYTHMS = ["week", "2 weeks", "4 weeks", "month", "2 months", "3 months", "6 months", "year", "2 years"];

/** Times a year, for yearly totals and monthly averages. */
export const perYear = (e: Every): number => ({ day: 365.25, week: 365.25 / 7, month: 12, year: 1 })[e.unit] / e.n;

/** The k-th time it falls, before any weekend move. */
function nth(b: Pick<Bill, "starts" | "every">, k: number): string {
  const { n, unit } = b.every;
  if (unit === "day") return addDays(b.starts, k * n);
  if (unit === "week") return addDays(b.starts, k * n * 7);
  return dayIn(addMonths(monthOf(b.starts), k * n * (unit === "year" ? 12 : 1)), Number(b.starts.slice(8, 10)));
}
function shift(date: string, weekend: Bill["weekend"]): string {
  const d = weekday(date);
  if (!weekend || (d !== 0 && d !== 6)) return date;
  if (weekend === "before") return addDays(date, d === 6 ? -1 : -2);
  return addDays(date, d === 6 ? 2 : 1);
}

/** Every date it falls on from `from` to `to`, both included. */
export function occurrences(b: Pick<Bill, "starts" | "every" | "ends" | "weekend">, from: string, to: string): string[] {
  if (!isISO(b.starts) || from > to) return [];
  // Start a little early: a weekend move can bring a date back into the range.
  const gap = { day: Infinity, week: Infinity, month: 1, year: 12 }[b.every.unit];
  const days = { day: 1, week: 7, month: 0, year: 0 }[b.every.unit] * b.every.n;
  let k = days
    ? Math.floor((Date.parse(from) - Date.parse(b.starts)) / 86400000 / days) - 3
    : Math.floor(monthsBetween(monthOf(b.starts), monthOf(from)) / (gap * b.every.n)) - 1;
  k = Math.max(0, k);
  const out: string[] = [];
  for (; ; k++) {
    const plain = nth(b, k);
    if (plain > addDays(to, 3) || (b.ends && plain > b.ends)) break;
    const d = shift(plain, b.weekend);
    if (d >= from && d <= to) out.push(d);
  }
  return out;
}

/** Dates due and not posted yet, oldest first. */
export function due(b: Bill, today: string): string[] {
  if (!b.active) return [];
  return occurrences(b, b.lastPosted ? addDays(b.lastPosted, 1) : "0001-01-01", today);
}
/** The next date still to come. */
export function nextDate(b: Bill, today: string): string | null {
  const from = b.lastPosted && b.lastPosted >= today ? addDays(b.lastPosted, 1) : addDays(today, 1);
  const dueNow = due(b, today)[0];
  if (dueNow) return dueNow;
  const years = b.every.unit === "year" ? b.every.n : 1;
  return occurrences(b, from, addDays(from, 366 * years + 40))[0] ?? null;
}

export const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "bill";
/** The same on every device, so one bill posted by two of them is still one entry. */
export const postingId = (b: Pick<Bill, "key">, date: string): string => `bill-${b.key}-${date}`;
export const CHECK_NOTE = "check amount";

export function posting(b: Bill, date: string): Entry {
  return {
    date,
    amount: b.kind === "bill" ? -b.amount : b.amount,
    what: b.name,
    category: b.kind === "transfer" ? "Transfer" : b.category,
    account: b.account,
    to: b.kind === "transfer" ? b.to : null,
    for: b.kind === "bill" && b.forJoint ? "joint" : "",
    note: b.varies ? CHECK_NOTE : "",
    id: postingId(b, date),
  };
}

/**
 * An entry made to repeat: what posts it from now on. The entry itself is the first time, so it isn't
 * posted again; nor is anything from before today, when it's dated back.
 */
export function repeatOf(e: Entry, every: Every, today: string, keys: string[]): Omit<Bill, "path"> {
  const name = e.what;
  const key = slug(name);
  const yesterday = addDays(today, -1);
  return {
    name, every, key: keys.includes(key) ? `${key}-${e.id}` : key,
    kind: e.to ? "transfer" : e.amount > 0 ? "income" : "bill",
    amount: Math.abs(e.amount), starts: e.date, ends: null, weekend: "", account: e.account, to: e.to,
    category: e.to ? "" : e.category, forJoint: e.for === "joint", varies: false, active: true,
    lastPosted: e.date > today ? yesterday : e.date > yesterday ? e.date : yesterday, details: null,
  };
}

export interface Upcoming {
  bill: Bill;
  date: string;
  amount: number;
}
/** What's still to be posted between tomorrow (or an overdue date) and `to`, in date order. */
export function upcoming(bills: Bill[], today: string, to: string): Upcoming[] {
  const out: Upcoming[] = [];
  for (const b of bills) {
    if (!b.active) continue;
    const from = b.lastPosted ? addDays(b.lastPosted, 1) : "0001-01-01";
    for (const date of occurrences(b, from, to)) out.push({ bill: b, date, amount: b.amount });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
}

/** Pence a year for one bill. */
export const yearly = (b: Bill): number => Math.round(b.amount * perYear(b.every));
export const monthly = (b: Bill): number => Math.round((b.amount * perYear(b.every)) / 12);

/** What a bill was posted at, oldest first. */
export function history(b: Pick<Bill, "key">, rows: Row[]): { date: string; amount: number }[] {
  const re = new RegExp(`^bill-${b.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d{4}-\\d{2}-\\d{2})$`);
  return rows.filter((r) => re.test(r.id)).map((r) => ({ date: r.date, amount: Math.abs(r.amount) })).sort((a, c) => a.date.localeCompare(c.date));
}
/** The last time its price changed, counting a new amount not posted yet. Not for bills that vary anyway. */
export function priceChange(b: Bill, rows: Row[]): { from: number; to: number; date: string | null } | null {
  if (b.varies) return null;
  const h = history(b, rows);
  if (!h.length) return null;
  if (h[h.length - 1].amount !== b.amount) return { from: h[h.length - 1].amount, to: b.amount, date: null };
  for (let i = h.length - 1; i > 0; i--) if (h[i].amount !== h[i - 1].amount) return { from: h[i - 1].amount, to: h[i].amount, date: h[i].date };
  return null;
}
