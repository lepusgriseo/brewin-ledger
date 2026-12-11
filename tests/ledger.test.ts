import { test } from "node:test";
import assert from "node:assert/strict";
import { accountIndex, balance, monthSummary, netWorth, rangeTotals, startOf, toSettle, unknownAccounts, worthOverTime } from "../src/ledger";
import { ACCOUNTS, CATS, IX, acc, row } from "./helpers";

const M = "2026-12";
const mine = (rows: ReturnType<typeof row>[]) => monthSummary(M, "mine", rows, IX, CATS);
const joint = (rows: ReturnType<typeof row>[]) => monthSummary(M, "joint", rows, IX, CATS);

test("balances: entries, transfers both ways, nothing before the opening date", () => {
  const rows = [row("2025-12-31", -999), row("2026-12-01", -1000), row("2026-12-02", 20000, { to: "Saver", category: "Transfer" }), row("2026-12-20", -5)];
  assert.equal(balance(ACCOUNTS[0], rows, "2026-12-10"), 79000);
  assert.equal(balance(ACCOUNTS[2], rows, "2026-12-10"), 70000);
  assert.equal(balance(acc("New", { opening: null, openingDate: null }), rows, "2026-12-10"), null);
  assert.equal(balance(acc("Main", { openingDate: "2026-12-05" }), rows, "2026-12-01"), null);
});

test("typed values hold until the next one", () => {
  const a = acc("Gold", { typed: true, opening: null, openingDate: null, values: [{ date: "2026-10-01", amount: 500 }, { date: "2026-12-01", amount: 700 }] });
  assert.deepEqual(["2026-09-30", "2026-11-30", "2026-12-01"].map((d) => balance(a, [], d)), [null, 500, 700]);
});

test("money moved into or out of a typed account counts until its next value", () => {
  const a = acc("Gold", { typed: true, opening: null, openingDate: null, values: [{ date: "2026-10-01", amount: 500 }, { date: "2026-12-01", amount: 700 }] });
  const rows = [row("2026-10-05", 100, { to: "Gold" }), row("2026-12-01", 40, { to: "Gold" }), row("2026-12-03", 30, { account: "Gold", to: "Main" })];
  assert.deepEqual(["2026-10-04", "2026-11-30", "2026-12-01", "2026-12-03"].map((d) => balance(a, rows, d)), [500, 600, 740, 710]);
  // Moving money between your own accounts never changes what you're worth.
  const all = [...ACCOUNTS, a];
  assert.equal(netWorth(all, rows, "2026-11-30"), netWorth(all, [], "2026-11-30"));
});

test("a value typed today includes what's logged today, and later entries still count", () => {
  const before = [row("2026-12-03", 40, { to: "Gold" })];
  const a = acc("Gold", { typed: true, opening: null, openingDate: null, values: [] });
  a.values = [{ date: "2026-12-03", amount: startOf(a, 900, before, "2026-12-03") }];
  assert.equal(balance(a, before, "2026-12-03"), 900);
  assert.equal(balance(a, [...before, row("2026-12-03", 25, { to: "Gold" })], "2026-12-03"), 925);
});

test("transfers between your own accounts, and paying the card off, are neither income nor spending", () => {
  const s = mine([row("2026-12-01", -1000, { account: "Card" }), row("2026-12-05", 1000, { to: "Card", category: "Transfer" }), row("2026-12-06", 500, { to: "Saver", category: "Transfer" })]);
  assert.deepEqual([s.income, s.spent], [0, 1000]);
});

test("a refund makes its category smaller and isn't income", () => {
  const s = mine([row("2026-12-01", -1000), row("2026-12-02", 400), row("2026-12-03", 200000, { category: "Pay" })]);
  assert.deepEqual([s.income, s.spent, s.lines[0].spent], [200000, 600, 600]);
});

test("a balance check's difference is shown on its own", () => {
  const s = mine([row("2026-12-01", -300, { category: "Adjustment" })]);
  assert.deepEqual([s.income, s.spent, s.adjusted], [0, 0, -300]);
});

test("paying into the joint account is your spending; what you buy for it isn't", () => {
  const rows = [row("2026-12-01", 15000, { to: "House", category: "Transfer" }), row("2026-12-02", -2610, { account: "Card", for: "joint" })];
  const s = mine(rows);
  assert.deepEqual([s.spent, s.lines.find((l) => l.name === "Joint")?.spent], [15000, 15000]);
  const j = joint(rows);
  assert.deepEqual([j.income, j.spent, j.lines[0].name], [15000, 2610, "Food"]);
  assert.equal(toSettle(rows, IX).total, 2610);
});

test("settling up moves the money back without touching either side's figures", () => {
  const rows = [row("2026-12-02", -2610, { account: "Card", for: "joint settled" }), row("2026-12-02", -1945, { account: "Card", for: "joint settled" }), row("2026-12-03", 4555, { account: "House", to: "Main", for: "settle", category: "Transfer" })];
  assert.deepEqual([mine(rows).spent, mine(rows).income, joint(rows).spent, joint(rows).income], [0, 0, 4555, 0]);
  assert.equal(toSettle(rows, IX).total, 0);
  assert.equal(balance(ACCOUNTS[3], rows, "2026-12-31"), 20000 - 4555);
  assert.equal(netWorth(ACCOUNTS, rows, "2026-12-31"), 150000);
});

test("a refund on something bought for the joint account lowers what it owes", () => {
  assert.equal(toSettle([row("2026-12-02", -2000, { for: "joint" }), row("2026-12-03", 500, { for: "joint" })], IX).total, 1500);
});

test("joint and other people's accounts stay out of your net worth and spending", () => {
  const rows = [row("2026-12-01", -5000, { account: "House" }), row("2026-12-01", 482, { account: "Sam's pot", category: "Pay" })];
  assert.deepEqual([mine(rows).spent, mine(rows).income], [0, 0]);
  assert.equal(netWorth(ACCOUNTS, rows, "2026-12-31"), 150000);
  assert.equal(joint(rows).spent, 5000);
});

test("budgets: total, unspent categories listed, unknown ones kept", () => {
  const s = mine([row("2026-12-01", -1000, { category: "Holiday / Flights" }), row("2026-12-01", -50, { category: "" })]);
  assert.equal(s.budget, 32000);
  assert.deepEqual(s.lines.map((l) => [l.name, l.spent, l.budget]), [["Holiday", 1000, null], ["No category", 50, null], ["Food", 0, 30000], ["Subscriptions", 0, 2000]]);
});

test("net worth at month ends, then today", () => {
  const list = [acc("Main", { openingDate: "2026-10-15" })];
  const pts = worthOverTime(list, [row("2026-11-30", -1000), row("2026-12-09", -500)], "2026-12-10");
  assert.deepEqual(pts.map((p) => [p.date, p.total]), [["2026-10-31", 100000], ["2026-11-30", 99000], ["2026-12-10", 98500]]);
  assert.deepEqual(worthOverTime([], [], "2026-12-10"), []);
});

test("days logged counts what you typed, not what posted itself", () => {
  const rows = [row("2026-12-01", -100), row("2026-12-01", -100), row("2026-12-02", -100, { id: "bill-x-2026-12-02" })];
  assert.deepEqual(rangeTotals("2026-12-01", "2026-12-07", rows, IX, CATS), { income: 0, spent: 300, daysLogged: 1, days: 7 });
});

test("an account with no note is pointed out", () => {
  assert.deepEqual(unknownAccounts([row("2026-12-01", -1, { account: "main" }), row("2026-12-01", -1, { account: "Mian" })], accountIndex(ACCOUNTS)).map((u) => u.name), ["Mian"]);
});

// The shape of the spreadsheet this replaces: three shared purchases on your own accounts, each paid
// back from the joint account to the penny, one at a time.
test("shared purchases paid back one by one come to exactly what was transferred", () => {
  const bought = [3380, 1945, 2610];
  const rows = bought.map((p, i) => row("2026-10-31", -p, { account: i ? "Card" : "Main", for: "joint" }));
  assert.equal(toSettle(rows, IX).total, 7935);
});

test("an account's entries, newest first, with the balance after each", async () => {
  const { accountEntries, balance } = await import("../src/ledger");
  const { acc, row } = await import("./helpers");
  const a = acc("Main", { opening: 10000, openingDate: "2026-02-01" });
  const rows = [
    row("2026-01-20", -500, { what: "Before" }),
    row("2026-02-03", -2000, { what: "Shop" }),
    row("2026-02-05", 3000, { what: "Out", account: "Main", to: "Saver", category: "Transfer" }),
    row("2026-02-06", 1500, { what: "In", account: "Saver", to: "Main", category: "Transfer" }),
    row("2026-02-07", -100, { what: "Elsewhere", account: "Card" }),
  ];
  const list = accountEntries(a, rows);
  assert.deepEqual(list.map((x) => x.row.what), ["In", "Out", "Shop", "Before"]);
  assert.deepEqual(list.map((x) => x.change), [1500, -3000, -2000, -500]);
  assert.deepEqual(list.map((x) => x.after), [6500, 5000, 8000, null]);
  assert.equal(list[0].after, balance(a, rows, "2026-02-28"));
  const t = acc("House", { typed: true, opening: null, openingDate: null, values: [{ date: "2026-02-04", amount: 50000 }] });
  assert.deepEqual(accountEntries(t, [row("2026-02-05", 1000, { account: "House" })]).map((x) => x.after), [51000]);
});

test("a day with nothing spent counts as logged, and as nothing spent", async () => {
  const { monthSummary, NO_SPEND, loggedOn } = await import("../src/ledger");
  const { IX, CATS, row } = await import("./helpers");
  const rows = [row("2026-12-02", 0, { what: NO_SPEND, category: NO_SPEND }), row("2026-12-03", -500)];
  const s = monthSummary("2026-12", "mine", rows, IX, CATS);
  assert.equal(s.daysLogged, 2);
  assert.equal(s.spent, 500);
  assert.ok(!s.lines.some((l) => l.name === NO_SPEND));
  assert.equal(loggedOn(rows, "2026-12-02"), true);
  assert.equal(loggedOn(rows, "2026-12-04"), false);
});
