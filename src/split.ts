// One purchase split across several categories: an entry for each part, sharing an ID stem ("abc~1",
// "abc~2"), so anything that doesn't know about splits sees ordinary entries and the totals stay right. Pure.

import type { Entry, Row } from "./table";

export const splitBase = (id: string): string | null => /^(.+)~\d+$/.exec(id)?.[1] ?? null;
export const partId = (base: string, n: number): string => `${base}~${n}`;
/** The parts of the purchase a row belongs to, in order; just the row when it isn't split. */
export function partsOf(row: Row, rows: Row[]): Row[] {
  const base = splitBase(row.id);
  if (!base) return [row];
  return rows.filter((r) => splitBase(r.id) === base).sort((a, b) => Number(a.id.slice(a.id.lastIndexOf("~") + 1)) - Number(b.id.slice(b.id.lastIndexOf("~") + 1)));
}
export interface Part {
  category: string;
  /** Pence, positive. */
  amount: number;
}
/** What's left to give a category: minus when the parts come to more than the total. */
export const leftOver = (total: number, parts: (number | null)[]): number => total - parts.reduce<number>((s, p) => s + (p ?? 0), 0);
/** The entries for a split purchase. The first part keeps the receipts. Money out, so amounts are minus. */
export function splitEntries(e: Entry, base: string, parts: Part[]): Entry[] {
  return parts.map((p, i) => {
    const { receipts, ...rest } = e;
    return { ...rest, category: p.category, amount: -Math.abs(p.amount), id: partId(base, i + 1), ...(i === 0 && receipts?.length ? { receipts } : {}) };
  });
}
