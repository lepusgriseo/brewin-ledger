// Tags for something that cuts across categories, such as a trip or a house move: written in an entry's
// note as #paris-trip, so every version keeps them. A tag can have a budget, kept in Budget.md. Pure.

import { Accounts, effect } from "./ledger";
import { plainMoney, toPence } from "./money";
import { Row, insertAfter, joinRow, mainOf, readTable, replaceLine, same } from "./table";

const TAG = /(^|\s)#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/gu;

/** The tags in a note, as written, each once. */
export function tagsIn(note: string): string[] {
  const out: string[] = [];
  for (const m of note.matchAll(TAG)) if (!out.some((t) => same(t, m[2]))) out.push(m[2]);
  return out;
}
/** A name made fit to be a tag: "Paris trip" → "paris-trip". */
export const asTag = (s: string): string => s.trim().replace(/^#/, "").replace(/\s+/g, "-").replace(/[^\p{L}\p{N}_\-/]/gu, "");
/** The note with the tag added, or taken out. */
export function withTag(note: string, tag: string, on: boolean): string {
  const has = tagsIn(note).some((t) => same(t, tag));
  if (on) return has ? note : `${note.trim()} #${tag}`.trim();
  return note.split(/\s+/).filter((w) => !(w.startsWith("#") && same(w.slice(1), tag))).join(" ").trim();
}

export interface TagTotal {
  tag: string;
  /** Pence spent, yours. */
  spent: number;
  entries: number;
  from: string;
  to: string;
  byCategory: { name: string; spent: number }[];
}
/** What each tag adds up to, newest first. */
export function tagTotals(rows: Row[], ix: Accounts, income: Set<string>): TagTotal[] {
  const m = new Map<string, TagTotal>();
  for (const r of rows) {
    for (const tag of tagsIn(r.note)) {
      const k = tag.toLowerCase();
      const t = m.get(k) ?? { tag, spent: 0, entries: 0, from: r.date, to: r.date, byCategory: [] };
      const e = effect(r, "mine", ix, income);
      t.entries++;
      if (r.date < t.from) t.from = r.date;
      if (r.date > t.to) t.to = r.date;
      if (e.kind === "spending") {
        t.spent += e.amount;
        const c = t.byCategory.find((x) => same(x.name, mainOf(e.category)));
        if (c) c.spent += e.amount;
        else t.byCategory.push({ name: mainOf(e.category), spent: e.amount });
      }
      m.set(k, t);
    }
  }
  for (const t of m.values()) t.byCategory.sort((a, b) => b.spent - a.spent);
  return [...m.values()].sort((a, b) => b.to.localeCompare(a.to) || a.tag.localeCompare(b.tag));
}
/** Tags used lately, most used first: offered when adding an entry. */
export function recentTags(rows: Row[], since: string, max = 6): string[] {
  const n = new Map<string, { tag: string; n: number }>();
  for (const r of rows) if (r.date >= since) for (const t of tagsIn(r.note)) n.set(t.toLowerCase(), { tag: n.get(t.toLowerCase())?.tag ?? t, n: (n.get(t.toLowerCase())?.n ?? 0) + 1 });
  return [...n.values()].sort((a, b) => b.n - a.n).slice(0, max).map((x) => x.tag);
}

// ── Budgets for tags, in Budget.md ──────────────────────────────────────────

export interface TagBudget {
  tag: string;
  budget: number;
  line: number;
  raw: string;
}
const NEED = ["tag", "budget"];
const HEAD = "## Tags";
const WORDS = "A budget for everything with a tag, whatever its category: #paris-trip on an entry's note.";
export function readTagBudgets(text: string): TagBudget[] {
  const out: TagBudget[] = [];
  for (const { cells: c, line, raw } of readTable(text, NEED)?.rows ?? []) {
    const tag = asTag(c.tag ?? "");
    const budget = toPence(c.budget ?? "");
    if (tag && budget !== null && !out.some((x) => same(x.tag, tag))) out.push({ tag, budget: Math.abs(budget), line, raw });
  }
  return out;
}
/** Sets a tag's budget, or with null takes it away. */
export function setTagBudget(text: string, tag: string, budget: number | null): string {
  const line = budget === null ? null : joinRow([`#${tag}`, plainMoney(budget)]);
  const at = readTagBudgets(text).find((x) => same(x.tag, tag));
  if (at) return replaceLine(text, at, line);
  if (line === null) return text;
  const t = readTable(text, NEED);
  return t ? insertAfter(text, t.lastLine, line) : `${text.replace(/\s*$/, "")}\n\n${HEAD}\n\n${WORDS}\n\n${joinRow(["Tag", "Budget"])}\n| --- | ---: |\n${line}\n`;
}
