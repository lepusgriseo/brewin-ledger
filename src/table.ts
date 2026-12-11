// The notes' tables: a month of transactions, the budget and the planned costs. Reading copes with
// columns in any order and rows typed by hand; writing only ever touches the one line it means to, so
// everything else in the note stays exactly as it was. Pure.

import { isISO, isMonth, monthName } from "./dates";
import { plainMoney, toPence } from "./money";
import { readReceipts, writeReceipts } from "./receipts";

// ── Any table ───────────────────────────────────────────────────────────────

export interface RawRow {
  /** Line number in the note, from 0. */
  line: number;
  raw: string;
  cells: Record<string, string>;
}
export interface RawTable {
  /** Column names in the note's order, lower case. */
  columns: string[];
  rows: RawRow[];
  /** Line of the last row, or of the |---| line when there are none. */
  lastLine: number;
}

/** Cells of a table line; `\|` is a literal bar. Read by hand: a lookbehind would fail on older iPhones. */
export function splitRow(line: string): string[] {
  const s = line.trim();
  const cells: string[] = [];
  let cell = "";
  for (let i = s.startsWith("|") ? 1 : 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (s[i] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else cell += s[i];
  }
  // Text after the last bar is a cell too, in a row typed without its closing bar.
  if (cell.trim() || !s.endsWith("|")) cells.push(cell.trim());
  return cells;
}
/** One line of table text; a cell can't hold a line break. */
export const joinRow = (cells: string[]): string => `| ${cells.map((c) => c.replace(/\s*[\r\n]+\s*/g, " ").replace(/\|/g, "\\|").trim()).join(" | ")} |`;

const isRule = (line: string): boolean => /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(line) && line.includes("-");

/** The first table whose heading has every one of `need` (lower case), or null. */
export function readTable(text: string, need: string[], avoid: string[] = []): RawTable | null {
  const lines = text.split("\n");
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!lines[i].includes("|") || !isRule(lines[i + 1])) continue;
    const columns = splitRow(lines[i]).map((c) => c.toLowerCase());
    if (!need.every((n) => columns.includes(n)) || avoid.some((n) => columns.includes(n))) continue;
    const rows: RawRow[] = [];
    let j = i + 2;
    for (; j < lines.length && lines[j].trim().startsWith("|"); j++) {
      const cells: Record<string, string> = {};
      splitRow(lines[j]).forEach((c, k) => columns[k] !== undefined && (cells[columns[k]] = c));
      rows.push({ line: j, raw: lines[j], cells });
    }
    return { columns, rows, lastLine: j - 1 };
  }
  return null;
}

/** Replaces one line (or removes it, with null), found by its text: where it was, else wherever it moved to. */
export function replaceLine(text: string, at: { line: number; raw: string }, next: string | null): string {
  const lines = text.split("\n");
  const i = lines[at.line] === at.raw ? at.line : lines.indexOf(at.raw);
  if (i < 0) throw new Error("That line has changed since. Have another look at it.");
  lines.splice(i, 1, ...(next === null ? [] : [next]));
  return lines.join("\n");
}

export function insertAfter(text: string, line: number, next: string): string {
  const lines = text.split("\n");
  lines.splice(line + 1, 0, next);
  return lines.join("\n");
}

// ── Transactions ────────────────────────────────────────────────────────────

/** Whom an entry is for: you (""), the joint account and still to be paid back, or paid back. */
export type For = "" | "joint" | "joint settled" | "settle";

export interface Entry {
  date: string;
  /** Pence: minus is money out. A transfer's amount is always positive. */
  amount: number;
  what: string;
  /** "Food & drink" or "Food & drink / Groceries". */
  category: string;
  account: string;
  /** A transfer's destination. */
  to: string | null;
  for: For;
  note: string;
  id: string;
  /** File names of its receipts and invoices, when it has any. */
  receipts?: string[];
}
/** An entry with where it sits, which is how it is found again to change it. */
export interface Row extends Entry {
  path: string;
  line: number;
  raw: string;
}
export interface Problem {
  path: string;
  line: number;
  raw: string;
  why: string;
}

export const COLUMNS = ["Date", "Amount", "What", "Category", "Account", "For", "Note", "ID", "Receipt"];
const NEED = ["date", "amount", "account"];
const ARROW = /\s*(?:→|->)\s*/;

export function cellsOf(e: Entry): Record<string, string> {
  return {
    date: e.date,
    amount: plainMoney(e.amount),
    what: e.what,
    category: e.category,
    account: e.to ? `${e.account} → ${e.to}` : e.account,
    for: e.for,
    note: e.note,
    id: e.id,
    receipt: writeReceipts(e.receipts),
  };
}
export const entryLine = (e: Entry, columns = COLUMNS.map((c) => c.toLowerCase())): string => {
  const c = cellsOf(e);
  return joinRow(columns.map((k) => c[k] ?? ""));
};

function entryOf(c: Record<string, string>): Entry | string {
  const date = c.date ?? "";
  if (!isISO(date)) return date ? `"${date}" isn't a date (YYYY-MM-DD)` : "no date";
  const amount = toPence(c.amount ?? "");
  if (amount === null) return c.amount ? `"${c.amount}" isn't an amount` : "no amount";
  const [from, to, extra] = (c.account ?? "").replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2").split(ARROW);
  if (!from) return "no account";
  if (extra !== undefined || to === "") return "a transfer needs one account on each side of the arrow";
  const f = (c.for ?? "").toLowerCase().replace(/[,✓]/g, "").replace(/\s+/g, " ").trim();
  if (f && f !== "joint" && f !== "joint settled" && f !== "settle") return `"${c.for}" in For isn't one of joint, joint settled or settle`;
  const receipts = readReceipts(c.receipt ?? "");
  return {
    date,
    amount: to ? Math.abs(amount) : amount,
    what: c.what ?? "",
    category: c.category ?? "",
    account: from,
    to: to ?? null,
    for: f as For,
    note: c.note ?? "",
    id: c.id ?? "",
    ...(receipts.length ? { receipts } : {}),
  };
}

export function readMonth(path: string, text: string): { rows: Row[]; problems: Problem[] } {
  const t = readTable(text, NEED);
  const rows: Row[] = [];
  const problems: Problem[] = [];
  if (!t) return { rows, problems: /\S/.test(text) ? [{ path, line: 0, raw: "", why: "no table with Date, Amount and Account columns" }] : [] };
  for (const r of t.rows) {
    if (!Object.values(r.cells).some((c) => c)) continue;
    const e = entryOf(r.cells);
    if (typeof e === "string") problems.push({ path, line: r.line, raw: r.raw, why: e });
    else rows.push({ ...e, path, line: r.line, raw: r.raw });
  }
  return { rows, problems };
}

/** The same entry can arrive twice when two devices post one bill: count it once, and say so if the copies differ. */
export function dedupe(rows: Row[]): { rows: Row[]; extra: Row[]; problems: Problem[] } {
  const seen = new Map<string, Row>();
  const out: Row[] = [];
  const extra: Row[] = [];
  const problems: Problem[] = [];
  for (const r of rows) {
    const first = r.id ? seen.get(r.id) : undefined;
    if (!first) {
      if (r.id) seen.set(r.id, r);
      out.push(r);
      continue;
    }
    if (entryLine(first) === entryLine(r)) extra.push(r);
    else problems.push({ path: r.path, line: r.line, raw: r.raw, why: `has the same ID as another entry (${r.id}), so it isn't counted` });
  }
  return { rows: out, extra, problems };
}

export function newMonthText(month: string, up: string): string {
  if (!isMonth(month)) throw new Error(`${month} isn't a month`);
  return `---\n${up ? `up: "[[${up}]]"\n` : ""}type: ledger-month\nmonth: ${month}\n---\n# ${monthName(month)}\n\n${joinRow(COLUMNS)}\n| --- | ---: | --- | --- | --- | --- | --- | --- | --- |\n`;
}
/** A month from before receipts has no column for them: added at the end, and only once an entry needs it. */
function withReceipts(text: string, e: Entry | null): string {
  const t = readTable(text, NEED);
  if (!t || !e?.receipts?.length || t.columns.includes("receipt")) return text;
  const lines = text.split("\n");
  const head = t.lastLine - t.rows.length - 1;
  lines[head] = joinRow([...splitRow(lines[head]), "Receipt"]);
  lines[head + 1] = joinRow([...splitRow(lines[head + 1]), "---"]);
  return lines.join("\n");
}

/** Adds an entry in date order, after any others from its day, in whatever columns the note has. */
export function addEntry(was: string, e: Entry): string {
  const text = withReceipts(was, e);
  const t = readTable(text, NEED);
  if (!t) throw new Error("This month's note has no transactions table.");
  let after = t.lastLine - t.rows.length;
  for (const r of t.rows) if (!((r.cells.date ?? "") > e.date)) after = r.line;
  return insertAfter(text, after, entryLine(e, t.columns));
}
/** Adds an entry as the last row, whatever its date: for encrypted notes, where the order isn't seen and Sync merges best. */
export function appendEntry(was: string, e: Entry): string {
  const text = withReceipts(was, e);
  const t = readTable(text, NEED);
  if (!t) throw new Error("This month's note has no transactions table.");
  return insertAfter(text, t.lastLine, entryLine(e, t.columns));
}
/** A month's rows put in date order, each day's in the order they were. An unreadable row stays after the one above it. */
export function sortMonth(text: string): string {
  const t = readTable(text, NEED);
  if (!t) return text;
  let at = "";
  const rows = t.rows.map((r) => ({ raw: r.raw, at: (at = isISO(r.cells.date ?? "") ? r.cells.date : at) }));
  rows.sort((a, b) => a.at.localeCompare(b.at));
  const lines = text.split("\n");
  lines.splice(t.lastLine - t.rows.length + 1, t.rows.length, ...rows.map((r) => r.raw));
  return lines.join("\n");
}
export function changeEntry(was: string, at: { line: number; raw: string }, e: Entry | null): string {
  const text = withReceipts(was, e);
  const t = readTable(text, NEED);
  return replaceLine(text, at, e ? entryLine(e, t?.columns) : null);
}

// ── Budget.md ───────────────────────────────────────────────────────────────

export type Kind = "spending" | "income";
export interface Category {
  name: string;
  kind: Kind;
  /** Pence a month; null when no budget is set. */
  mine: number | null;
  joint: number | null;
  subs: string[];
}
const BUDGET_NEED = ["category", "mine", "joint"];

export function readBudget(text: string): Category[] {
  const out: Category[] = [];
  for (const { cells: c } of readTable(text, BUDGET_NEED, ["when"])?.rows ?? []) {
    if (!c.category || out.some((x) => same(x.name, c.category))) continue;
    out.push({
      name: c.category,
      kind: /^income$/i.test(c.kind ?? "") ? "income" : "spending",
      mine: toPence(c.mine ?? ""),
      joint: toPence(c.joint ?? ""),
      subs: (c.subcategories ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    });
  }
  return out;
}
const budgetRow = (c: Category): string =>
  joinRow([c.name, c.kind, c.mine === null ? "" : plainMoney(c.mine), c.joint === null ? "" : plainMoney(c.joint), c.subs.join(", ")]);

/** Budget.md with this list of categories; anything written around the table stays. */
export function writeBudget(text: string, cats: Category[]): string {
  const table = [joinRow(["Category", "Kind", "Mine", "Joint", "Subcategories"]), "| --- | --- | ---: | ---: | --- |", ...cats.map(budgetRow)];
  const t = readTable(text, BUDGET_NEED, ["when"]);
  if (!t) {
    // Before the table of other months, if there is one, so it stays the first.
    const at = text.search(/^## Other months/m);
    return at < 0 ? `${text.replace(/\s*$/, "")}\n\n${table.join("\n")}\n` : `${text.slice(0, at)}${table.join("\n")}\n\n${text.slice(at)}`;
  }
  const lines = text.split("\n");
  const start = t.lastLine - t.rows.length - 1;
  lines.splice(start, t.lastLine - start + 1, ...table);
  return lines.join("\n");
}

// ── Planned.md ──────────────────────────────────────────────────────────────

export interface Planned {
  /** A month (2027-03), or a day in it. */
  when: string;
  /** Pence, positive: what it will cost. */
  amount: number;
  what: string;
  category: string;
  done: boolean;
  line: number;
  raw: string;
}
const PLANNED_NEED = ["when", "amount", "what"];
export const PLANNED_TABLE = `${joinRow(["When", "Amount", "What", "Category", "Done"])}\n| --- | ---: | --- | --- | --- |\n`;

export function readPlanned(path: string, text: string): { planned: Planned[]; problems: Problem[] } {
  const planned: Planned[] = [];
  const problems: Problem[] = [];
  for (const { cells: c, line, raw } of readTable(text, PLANNED_NEED)?.rows ?? []) {
    if (!Object.values(c).some((x) => x)) continue;
    const amount = toPence(c.amount ?? "");
    if (!isISO(c.when) && !isMonth(c.when)) problems.push({ path, line, raw, why: `"${c.when}" isn't a month (YYYY-MM) or a date` });
    else if (amount === null) problems.push({ path, line, raw, why: `"${c.amount}" isn't an amount` });
    else planned.push({ when: c.when, amount: Math.abs(amount), what: c.what, category: c.category ?? "", done: !!c.done && !/^(no|false)$/i.test(c.done), line, raw });
  }
  return { planned, problems };
}
export const plannedLine = (p: Omit<Planned, "line" | "raw">): string => joinRow([p.when, plainMoney(p.amount), p.what, p.category, p.done ? "yes" : ""]);
export function addPlanned(text: string, p: Omit<Planned, "line" | "raw">): string {
  const t = readTable(text, PLANNED_NEED);
  return t ? insertAfter(text, t.lastLine, plannedLine(p)) : `${text.replace(/\s*$/, "")}\n\n${PLANNED_TABLE}${plannedLine(p)}\n`;
}

// ── Names ───────────────────────────────────────────────────────────────────

export const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
/** "Food & drink / Groceries" → "Food & drink". */
export const mainOf = (category: string): string => category.split(/\s+\/\s+/)[0].trim();
export const subOf = (category: string): string => category.split(/\s+\/\s+/).slice(1).join(" / ").trim();
/** A category under its main category's new name, subcategory kept; null when it isn't that one. */
export function recategorise(category: string, renames: [string, string][]): string | null {
  const hit = renames.find(([from]) => category.trim() && same(mainOf(category), from));
  if (!hit) return null;
  const sub = subOf(category);
  return sub ? `${hit[1]} / ${sub}` : hit[1];
}

// ── Two copies of one note ──────────────────────────────────────────────────

/** `a` with whatever only `b` has, for a month or Planned.md; null when they differ in a way that can't be joined. */
export function joinNotes(rel: string, a: string, b: string): string | null {
  if (a.trim() === b.trim()) return a;
  if (rel.startsWith("Transactions/")) {
    const have = new Set(readMonth(rel, a).rows.map((r) => r.id || r.raw.trim()));
    const lines = new Set(a.split("\n").map((l) => l.trim()));
    const got = readMonth(rel, b);
    let out = readTable(a, NEED) ? a : null;
    for (const r of got.rows) if (out !== null && !(r.id ? have.has(r.id) && lines.has(r.raw.trim()) : have.has(r.raw.trim()))) out = addEntry(out, r);
    for (const p of got.problems) if (out !== null && p.raw && !lines.has(p.raw.trim())) out = insertAfter(out, readTable(out, NEED)!.lastLine, p.raw);
    return out;
  }
  if (rel === "Planned.md") {
    const lines = new Set(a.split("\n").map((l) => l.trim()));
    return readPlanned(rel, b).planned.reduce((s, p) => (lines.has(p.raw.trim()) ? s : addPlanned(s, p)), a);
  }
  return null;
}
