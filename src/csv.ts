// A bank's CSV file, read on the device and compared with the Ledger: what's in both, what's missing
// from the Ledger, what differs, and what's only in the Ledger. Nothing is sent anywhere. Pure.

import { Account, potsOf } from "./ledger";
import { toPence } from "./money";
import { addDays, isISO } from "./dates";
import { Row, same } from "./table";

// ── Reading the file ────────────────────────────────────────────────────────

/** Rows of cells. Copes with quotes, "" inside quotes, line breaks inside quotes, and , ; or tab. */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, "");
  const first = t.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const sep = [",", ";", "\t"].map((s) => ({ s, n: first.split(s).length })).sort((a, b) => b.n - a.n)[0].s;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some((c) => c)) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c)) rows.push(row);
  return rows;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export type DateOrder = "dmy" | "mdy" | "ymd";
/** A date as the bank wrote it: 05/12/2026, 2026-12-05, 5 Dec 2026, 05-Dec-26. */
export function readDate(s: string, order: DateOrder = "dmy"): string | null {
  const t = s.trim().replace(/T.*$/, "");
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = /^(\d{1,2})[-/. ]([A-Za-z]{3})[A-Za-z]*[-/. ,]+(\d{2}|\d{4})$/.exec(t))) [d, mo, y] = [+m[1], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[3]];
  else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(t))) [d, mo, y] = order === "mdy" ? [+m[2], +m[1], +m[3]] : [+m[1], +m[2], +m[3]];
  else return null;
  if (y < 100) y += 2000;
  const iso = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return mo >= 1 && isISO(iso) ? iso : null;
}
/** An amount as the bank wrote it: -12.50, (12.50), £1,234.56, 12.50 DR. Pence; null if it isn't one. */
export function readAmount(s: string): number | null {
  let t = s.trim().replace(/[£$€\s]/g, "");
  if (!t) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(t)) {
    sign = -1;
    t = t.slice(1, -1);
  }
  if (/DR$/i.test(t)) {
    sign = -1;
    t = t.slice(0, -2);
  } else if (/CR$/i.test(t)) t = t.slice(0, -2);
  const v = toPence(t.replace(/,(?=\d{3}(\D|$))/g, ""));
  return v === null ? null : sign * v;
}

export interface Columns {
  date: number;
  text: number;
  /** One column, minus for money out. */
  amount: number;
  /** Or two: paid out, paid in. */
  out: number;
  in: number;
  /** The file has a heading row. */
  head: boolean;
  order: DateOrder;
  /** Money out shown as plus, as card statements often do. */
  flip: boolean;
}

/** Which column is which, from the heading's words and what's in the columns. -1: not found. */
export function guessColumns(rows: string[][]): Columns {
  const head = rows[0] ?? [];
  const body = rows.slice(1, 40);
  const hasHead = head.some((c) => /[a-z]{3}/i.test(c)) && !head.some((c) => readDate(c) !== null || readAmount(c) !== null);
  const find = (re: RegExp) => head.findIndex((c) => re.test(c));
  const width = Math.max(...rows.slice(0, 40).map((r) => r.length));
  const share = (i: number, ok: (s: string) => boolean) => (body.length ? body.filter((r) => ok(r[i] ?? "")).length / body.length : 0);
  let date = hasHead ? find(/date/i) : -1;
  if (date < 0) for (let i = 0; i < width && date < 0; i++) if (share(i, (s) => readDate(s) !== null) > 0.8) date = i;
  let out = hasHead ? find(/(paid|money|debit).?out|withdraw|debit/i) : -1;
  let inn = hasHead ? find(/(paid|money|credit).?in|deposit|credit/i) : -1;
  if (out === inn) out = inn = -1;
  let amount = hasHead ? find(/amount|value/i) : -1;
  if (amount < 0 && (out < 0 || inn < 0)) {
    out = inn = -1;
    const nums = [...Array(width).keys()].filter((i) => i !== date && share(i, (s) => !s || readAmount(s) !== null) > 0.9 && share(i, (s) => readAmount(s) !== null) > 0.3);
    // A running balance is the last money column, usually; the amount comes before it.
    amount = nums.length ? nums[0] : -1;
  }
  let text = hasHead ? find(/desc|detail|narrative|payee|merchant|name|reference|memo|transaction/i) : -1;
  if (text < 0 || text === date || text === amount) {
    const words = [...Array(width).keys()].filter((i) => i !== date && i !== amount && i !== out && i !== inn).sort((a, b) => share(b, (s) => /[a-z]{3}/i.test(s)) - share(a, (s) => /[a-z]{3}/i.test(s)));
    text = words[0] ?? -1;
  }
  const dates = body.map((r) => r[date] ?? "");
  const order: DateOrder = dates.some((s) => /^\d{1,2}[-/.](1[3-9]|2\d|3[01])[-/.]/.test(s)) ? "mdy" : "dmy";
  const two = out >= 0 && inn >= 0;
  return { date, text, amount: two ? -1 : amount, out: two ? out : -1, in: two ? inn : -1, head: hasHead, order, flip: false };
}

export interface BankLine {
  date: string;
  /** Pence, minus: money out of the account. */
  amount: number;
  text: string;
  /** Where in the file, from 0, for telling lines apart. */
  at: number;
}
/** The file's lines with a date and an amount; the others, such as totals, are left out. */
export function bankLines(rows: string[][], c: Columns): BankLine[] {
  const out: BankLine[] = [];
  rows.slice(c.head ? 1 : 0).forEach((r, at) => {
    const date = readDate(r[c.date] ?? "", c.order);
    let amount: number | null = null;
    if (c.amount >= 0) amount = readAmount(r[c.amount] ?? "");
    else if (c.out >= 0 && c.in >= 0) {
      const o = readAmount(r[c.out] ?? "");
      const i = readAmount(r[c.in] ?? "");
      amount = o === null && i === null ? null : (i ?? 0) - Math.abs(o ?? 0);
    }
    if (!date || amount === null || amount === 0) return;
    out.push({ date, amount: c.flip ? -amount : amount, text: (r[c.text] ?? "").replace(/\s+/g, " ").trim(), at });
  });
  return out;
}

// ── Comparing ───────────────────────────────────────────────────────────────

export interface Compared {
  /** In both. `days` is how far apart their dates are. */
  matched: { bank: BankLine; row: Row; days: number }[];
  /** On the bank's file, not in the Ledger. */
  missing: BankLine[];
  /** Very likely the same, but the amount differs. */
  different: { bank: BankLine; row: Row }[];
  /** In the Ledger over the file's dates, not on the file. */
  onlyLedger: Row[];
  from: string;
  to: string;
}

/** What an entry does to this account (its pots included): money in plus, out minus; null if it doesn't touch it. */
export function changeTo(r: Row, a: Account, all: Account[]): number | null {
  const names = [a, ...potsOf(a, all)].map((x) => x.name);
  const has = (n: string | null) => !!n && names.some((x) => same(x, n));
  const from = has(r.account);
  const to = has(r.to);
  // Between an account and its own pots: the bank never sees it.
  if (from && to) return null;
  if (r.to) return from ? -r.amount : to ? r.amount : null;
  return from ? r.amount : null;
}
const words = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
const alike = (a: string, b: string): boolean => {
  const x = words(a);
  const y = words(b);
  return x.some((w) => y.some((v) => v.startsWith(w) || w.startsWith(v)));
};

/** Compares the bank's lines with the account's entries over the same dates. Each entry is used once. */
export function compare(bank: BankLine[], a: Account, all: Account[], rows: Row[], slack = 3): Compared {
  const dates = bank.map((b) => b.date).sort();
  const from = dates[0] ?? "";
  const to = dates[dates.length - 1] ?? "";
  const pool = rows.filter((r) => r.date >= addDays(from, -slack) && r.date <= addDays(to, slack) && changeTo(r, a, all) !== null);
  const used = new Set<Row>();
  const res: Compared = { matched: [], missing: [], different: [], onlyLedger: [], from, to };
  const left: BankLine[] = [];
  // Nearest date first, so two of the same amount pair up the right way round.
  for (const b of [...bank].sort((x, y) => x.date.localeCompare(y.date))) {
    let best: { row: Row; days: number } | null = null;
    for (const r of pool) {
      if (used.has(r) || changeTo(r, a, all) !== b.amount) continue;
      const days = Math.abs(Math.round((Date.parse(r.date) - Date.parse(b.date)) / 86400000));
      if (days <= slack && (!best || days < best.days)) best = { row: r, days };
    }
    if (best) {
      used.add(best.row);
      res.matched.push({ bank: b, ...best });
    } else left.push(b);
  }
  for (const b of left) {
    // Same day or the next, and a name alike: the same thing with a different amount.
    const r = pool.find((x) => !used.has(x) && Math.abs(Date.parse(x.date) - Date.parse(b.date)) <= 86400000 && alike(x.what, b.text) && Math.sign(changeTo(x, a, all)!) === Math.sign(b.amount));
    if (r) {
      used.add(r);
      res.different.push({ bank: b, row: r });
    } else res.missing.push(b);
  }
  res.onlyLedger = pool.filter((r) => !used.has(r) && r.date >= from && r.date <= to);
  return res;
}

/** A bank's description made readable as a name: "CARD PAYMENT TO TESCO STORES 3297 ON 05-12" → "Tesco Stores". */
export function cleanName(text: string): string {
  let t = text.replace(/\b(card payment to|card purchase|contactless|pos|visa|debit card|faster payment|fpo|fpi|bgc|dd|so|tfr|on \d{1,2}[-/]\d{1,2}([-/]\d{2,4})?)\b/gi, " ");
  t = t.replace(/\b\d{3,}\b|\*+|\b[A-Z]{2}\d+\b/g, " ").replace(/\s+/g, " ").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").trim();
  if (!t) return text.trim();
  return t === t.toUpperCase() ? t.toLowerCase().replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase()) : t;
}
