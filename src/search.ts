// Searching every entry. Each word must match something about it: its name, amount, account, category,
// note or date ("2026-11", "november"). ">50" and "<10" match amounts; "receipt" chips are separate. Pure.

import { monthName, monthOf } from "./dates";
import { plainMoney, toPence } from "./money";
import type { Row } from "./table";

export type ReceiptFilter = "any" | "with" | "without";

export function matcher(query: string, receipts: ReceiptFilter = "any"): (r: Row) => boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const tests = words.map((w): ((r: Row, hay: string) => boolean) => {
    const cmp = /^([<>]=?|=)£?(\d[\d,]*(?:\.\d{1,2})?)$/.exec(w);
    if (cmp) {
      const v = toPence(cmp[2])!;
      const op = cmp[1];
      return (r) => {
        const a = Math.abs(r.amount);
        return op === ">" ? a > v : op === ">=" ? a >= v : op === "<" ? a < v : op === "<=" ? a <= v : a === v;
      };
    }
    const bare = w.replace(/^£/, "");
    return (_, hay) => hay.includes(bare);
  });
  return (r) => {
    const n = r.receipts?.length ?? 0;
    if ((receipts === "with" && !n) || (receipts === "without" && n)) return false;
    if (!tests.length) return true;
    const money = plainMoney(Math.abs(r.amount));
    const hay = [r.what, r.category, r.account, r.to ?? "", r.note, r.for, r.date, monthName(monthOf(r.date)), money, money.replace(/,/g, "")].join("\n").toLowerCase();
    return tests.every((t) => t(r, hay));
  };
}
