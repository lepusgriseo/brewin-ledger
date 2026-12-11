import { test } from "node:test";
import assert from "node:assert/strict";
import { averageMonths, billsToCome, lookAhead } from "../src/forecast";
import { goalProgress, grow, monthsTo, neededPerMonth } from "../src/goals";
import { accountFm, accountFrom, billFm, billFrom, filled, goalFrom, merge } from "../src/records";
import { exact, payees, suggest } from "../src/payees";
import { accountIndex } from "../src/ledger";
import { ACCOUNTS, CATS, IX, acc, bill, row } from "./helpers";

const base = { today: "2026-12-10", accounts: ACCOUNTS, ix: IX, rows: [] as ReturnType<typeof row>[], bills: [] as ReturnType<typeof bill>[], cats: CATS, planned: [] };

test("every month adds up, and each opens where the last closed", () => {
  const a = lookAhead({
    ...base,
    rows: [row("2026-12-02", -10000)],
    bills: [bill("Pay", { kind: "income", category: "Pay", amount: 200000, starts: "2026-12-26" }), bill("Music", { amount: 1200, lastPosted: "2026-11-15" }), bill("Save", { kind: "transfer", to: "Saver", amount: 30000, starts: "2026-12-28" }), bill("House", { kind: "transfer", to: "House", amount: 40000, starts: "2026-12-28" })],
    planned: [{ when: "2027-03", amount: 25000, what: "Car", category: "", done: false, line: 0, raw: "" }, { when: "2027-03", amount: 99999, what: "Done", category: "", done: true, line: 0, raw: "" }],
    extraSaving: 5000,
  });
  assert.equal(a.months.length, 12);
  assert.equal(a.basis, "budget");
  let open = 90000;
  for (const m of a.months) {
    assert.equal(m.opening, open);
    assert.equal(m.closing, m.opening + m.income - m.bills - m.moved - m.planned - m.everyday - m.extra);
    assert.ok(m.lowest <= Math.max(m.opening, m.closing) && m.lowestDate.startsWith(m.month));
    open = m.closing;
  }
  const [dec, jan, , mar] = a.months;
  // December: £100 of Food's £300 is gone; £12 of Subscriptions' £20 is the music bill.
  assert.deepEqual([dec.income, dec.bills, dec.moved, dec.everyday], [200000, 1200, 70000, 20000 + 800]);
  assert.equal(jan.everyday, 30800);
  assert.equal(mar.planned, 25000);
});

test("a bill over its category's budget isn't counted twice", () => {
  const a = lookAhead({ ...base, bills: [bill("Big", { amount: 5000, starts: "2027-01-05" })] });
  assert.deepEqual([a.months[1].bills, a.months[1].everyday], [5000, 30000]);
});

test("with no budget, the average of full months logged", () => {
  const cats = CATS.map((c) => ({ ...c, mine: null }));
  const rows = [row("2026-10-03", -3000), row("2026-11-03", -5000), row("2026-11-04", -700, { id: "bill-x-2026-11-04" })];
  assert.deepEqual(averageMonths(rows, "2026-12-10"), ["2026-11", "2026-10"]);
  const a = lookAhead({ ...base, cats, rows });
  assert.equal(a.basis, "average");
  assert.equal(a.months[1].everyday, 4000);
  assert.deepEqual(averageMonths([row("2026-11-20", -1)], "2026-12-10"), []);
  assert.equal(lookAhead({ ...base, cats }).basis, "none");
});

test("the lowest point is the day before pay", () => {
  const a = lookAhead({ ...base, cats: [], bills: [bill("Rent", { amount: 90000, starts: "2027-01-02" }), bill("Pay", { kind: "income", amount: 200000, starts: "2027-01-26" })] });
  assert.deepEqual([a.months[1].lowest, a.months[1].lowestDate], [10000, "2027-01-02"]);
  assert.equal(a.months[1].closing, 210000);
});

test("bills kept back from left to spend: yours and the joint pay-in, not savings or shared bills", () => {
  const list = [bill("A", { starts: "2026-12-12" }), bill("Saver", { kind: "transfer", to: "Saver", starts: "2026-12-12", amount: 7 }), bill("House", { kind: "transfer", to: "House", starts: "2026-12-12", amount: 400 }), bill("S", { forJoint: true, starts: "2026-12-12" }), bill("Pay", { kind: "income", starts: "2026-12-12" }), bill("Jan", { starts: "2027-01-12" })];
  assert.equal(billsToCome(list, IX, "2026-12-10"), 1400);
});

test("goals: interest, when, and how much is needed", () => {
  assert.equal(monthsTo(0, 120000, 10000, 0), 12);
  assert.equal(monthsTo(50000, 50000, 0, 0), 0);
  assert.equal(monthsTo(100, 200, 0, 0), null);
  const n = neededPerMonth(100000, 500000, 4, 24);
  assert.ok(grow(100000, n, 4, 24) >= 500000 && grow(100000, n - 2, 4, 24) < 500000);
  assert.equal(grow(100000, 0, 5, 12), 105000);
});

test("a goal counts its accounts and the regular transfers into them", () => {
  const goal = { path: "", name: "Fund", target: 110000, by: "2027-06", accounts: ["Saver"], active: true };
  const bills = [bill("S", { kind: "transfer", to: "Saver", amount: 10000 })];
  const p = goalProgress(goal, [], bills, IX, "2026-12-10");
  assert.deepEqual([p.saved, p.monthly, p.month, p.needed, p.onTrack], [50000, 10000, "2027-06", 10000, true]);
  assert.equal(goalProgress(goal, [], [], IX, "2026-12-10").onTrack, false);
  assert.equal(goalProgress(goal, [], bills, IX, "2026-12-10", 50000).month, "2027-01");
});

test("account, bill and goal notes read back as they were written", () => {
  const a = acc("Main", { bank: "Example Bank", opening: 12345, rate: 1.5, checked: "2026-12-01" });
  assert.deepEqual(accountFrom(a.path, a.name, accountFm(a)), a);
  const g = acc("Gold", { typed: true, opening: null, openingDate: null, values: [{ date: "2026-12-01", amount: 590400 }], spendable: false, group: "Investment" });
  assert.deepEqual(accountFrom(g.path, g.name, accountFm(g)), g);
  const b = bill("Music", { weekend: "after", varies: true, forJoint: true, lastPosted: "2026-12-15", details: "[[Music Subscription]]", setAside: "Bills pot" });
  assert.deepEqual(billFrom(b.path, b.name, billFm(b)).bill, b);
  assert.equal(billFrom("p", "X", { every: "month", starts: "2026-12-01", account: "Main" }).why, "no amount");
  assert.deepEqual(goalFrom("p", "G", { target: 3000, by: "2027-06", accounts: ["[[A/Saver|S]]"] }).goal?.accounts, ["Saver"]);
  assert.equal(accountIndex([a]).get("main"), a);
});

test("a draft bill needs nothing but how often; properties we don't own stay", () => {
  assert.equal(billFrom("p", "X", { every: "month", active: false }).bill?.active, false);
  const fm = { up: "[[Money]]", mine: 1, ends: "2026-01-01" };
  merge(fm, { ends: null, weekend: null, amount: 5 });
  assert.deepEqual(fm, { up: "[[Money]]", mine: 1, ends: null, amount: 5 });
  assert.deepEqual(filled({ a: null, b: false, c: "", d: 0 }), { b: false, d: 0 });
});

test("names typed before come back with their last category and account", () => {
  const all = payees([row("2026-11-01", -1, { what: "Corner Shop", category: "Fun" }), row("2026-12-01", -1, { what: "corner shop", category: "Food / Groceries", account: "Card", for: "joint" }), row("2026-12-01", -1, { what: "Coop" }), row("2026-12-02", -1, { what: "Music", id: "bill-m-2026-12-02" })]);
  assert.equal(all.length, 2);
  assert.deepEqual([exact(all, "CORNER SHOP")?.category, exact(all, "corner shop")?.joint], ["Food / Groceries", true]);
  assert.deepEqual(suggest(all, "sh", "2026-12-10").map((p) => p.what), ["corner shop"]);
  assert.equal(suggest(all, "", "2026-12-10")[0].what, "corner shop");
});
