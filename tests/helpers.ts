import { Account, accountIndex } from "../src/ledger";
import { Bill } from "../src/bills";
import { Category, Entry, Row, entryLine } from "../src/table";

export const acc = (name: string, o: Partial<Account> = {}): Account => ({
  path: `A/${name}.md`, name, bank: "", group: "Current", owner: "me", opening: 100000, openingDate: "2026-01-01", rate: 0,
  values: [], typed: false, spendable: true, closed: false, checked: null, agreed: [], potOf: null, card: null, rates: [], payment: null, units: null, paidIn: null, isa: null, licence: null, ...o,
});
export const ACCOUNTS = [
  acc("Main"),
  acc("Card", { group: "Credit card", opening: 0 }),
  acc("Saver", { group: "Savings", spendable: false, opening: 50000 }),
  acc("House", { owner: "joint", opening: 20000, spendable: false }),
  acc("Sam's pot", { owner: "other", opening: 30000, spendable: false }),
];
export const IX = accountIndex(ACCOUNTS);
export const CATS: Category[] = [
  { name: "Food", kind: "spending", mine: 30000, joint: 20000, subs: ["Groceries"] },
  { name: "Fun", kind: "spending", mine: null, joint: null, subs: [] },
  { name: "Subscriptions", kind: "spending", mine: 2000, joint: null, subs: [] },
  { name: "Pay", kind: "income", mine: null, joint: null, subs: [] },
];
let n = 0;
export const row = (date: string, amount: number, o: Partial<Entry> = {}): Row => {
  const e: Entry = { date, amount, what: "Thing", category: "Food", account: "Main", to: null, for: "", note: "", id: `t${++n}`, ...o };
  return { ...e, path: `T/${date.slice(0, 7)}.md`, line: n, raw: entryLine(e) };
};
export const bill = (name: string, o: Partial<Bill> = {}): Bill => ({
  path: `B/${name}.md`, name, kind: "bill", amount: 1000, every: { n: 1, unit: "month" }, starts: "2026-01-15", ends: null, weekend: "",
  account: "Main", to: null, category: "Subscriptions", forJoint: false, varies: false, active: true, lastPosted: null, key: name.toLowerCase(), details: null, setAside: null, renews: null, trial: false, ...o,
});
