// Receipts and invoices: what their files are called, and how an entry names them in its row. Pure.

import { plainMoney } from "./money";
import type { Entry } from "./table";

/** A picture or PDF picked for an entry, not saved yet. Pictures have already been made into JPEGs. */
export interface Attach {
  ext: "jpg" | "pdf";
  data: ArrayBuffer;
}

const KINDS = /\.(jpe?g|png|webp|gif|heic|pdf)$/i;
export const isReceiptFile = (name: string): boolean => KINDS.test(name);
export const extOf = (name: string): string => name.slice(name.lastIndexOf(".") + 1).toLowerCase();
export const isPdf = (name: string): boolean => extOf(name) === "pdf";

/** An encrypted Ledger keeps its receipts under codes: a name like "Tesco 45.20" would give them away. */
export const isCoded = (name: string): boolean => /^[0-9a-f]{20}\.[a-z]+$/.test(name);
export const codeFor = (ext: string): string => `${Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, "0")).join("")}.${ext}`;

/** In front of a coded file's name once it's plain again, until it gets its proper name. */
const PLAIN = "plain-";
export const asPlain = (coded: string): string => PLAIN + coded;
/** The code a file had, if it's one of those. */
export const fromPlain = (name: string): string | null => (name.startsWith(PLAIN) && isCoded(name.slice(PLAIN.length)) ? name.slice(PLAIN.length) : null);

// ── Names that match the entry ──────────────────────────────────────────────

const clean = (s: string): string => s.replace(/[\\/:*?"<>|#^[\]→]/g, " ").replace(/->/g, " ").replace(/\s+/g, " ").trim();

/** "2026-12-11 Corner shop 45.20": its date, what it was and how much. */
export function baseName(e: Pick<Entry, "date" | "what" | "amount">): string {
  const what = Array.from(clean(e.what)).slice(0, 60).join("").trim();
  return [e.date, what || "Receipt", plainMoney(Math.abs(e.amount)).replace(/,/g, "")].join(" ");
}
/** That name for one file, numbered when it's taken: "… 45.20 (2).jpg". */
export function matchingName(e: Pick<Entry, "date" | "what" | "amount">, ext: string, taken: (name: string) => boolean): string {
  const base = baseName(e);
  for (let n = 1; ; n++) {
    const name = `${base}${n > 1 ? ` (${n})` : ""}.${ext}`;
    if (!taken(name)) return name;
  }
}
/** Whether a file already has the name its entry gives it, numbered or not. */
export function isMatching(e: Pick<Entry, "date" | "what" | "amount">, name: string): boolean {
  const base = baseName(e).toLowerCase();
  const n = name.slice(0, name.lastIndexOf(".")).toLowerCase();
  return n === base || (n.startsWith(`${base} (`) && /^ \(\d+\)$/.test(n.slice(base.length)));
}

// ── In the table ────────────────────────────────────────────────────────────

export function readReceipts(cell: string): string[] {
  const out: string[] = [];
  for (const m of cell.matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
    const name = m[1].split("/").pop()!.trim();
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}
export const writeReceipts = (names: string[] | undefined): string => (names ?? []).map((n) => `[[${n}]]`).join(" ");
