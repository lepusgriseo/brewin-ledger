import { test } from "node:test";
import assert from "node:assert/strict";
import { money, plainMoney, pounds, toPence } from "../src/money";
import { Entry, addEntry, addPlanned, changeEntry, dedupe, newMonthText, readBudget, readMonth, readPlanned, splitRow, writeBudget } from "../src/table";

const e = (o: Partial<Entry> = {}): Entry => ({ date: "2026-12-10", amount: -995, what: "Corner shop", category: "Food / Groceries", account: "Main", to: null, for: "", note: "", id: "a1", ...o });

test("amounts: what people type, to whole pence", () => {
  const cases: [unknown, number | null][] = [["9.95", 995], ["£1,234.5", 123450], ["-£5", -500], ["£-5", -500], ["−3.20", -320], ["(12.00)", -1200], [".5", 50], ["12.", 1200], [19.99, 1999], [0.1 + 0.2, 30], ["", null], ["abc", null], ["1.234", null], ["1,23", null], [NaN, null], ["0", 0]];
  for (const [v, want] of cases) assert.equal(toPence(v), want, String(v));
  assert.equal(money(-123456), "−£1,234.56");
  assert.equal(money(100000000), "£1,000,000.00");
  assert.equal(plainMoney(-5), "-0.05");
  assert.equal(pounds(-40), "£0");
});

test("a month's note: write, read back, in date order", () => {
  let t = newMonthText("2026-12", "Money");
  t = addEntry(t, e());
  t = addEntry(t, e({ date: "2026-12-02", what: "Bus", id: "a2" }));
  t = addEntry(t, e({ date: "2026-12-10", what: "Later that day", id: "a3" }));
  t = addEntry(t, e({ date: "2026-12-11", amount: 5000, what: "To savings", category: "Transfer", account: "Main", to: "Saver", id: "a4" }));
  const { rows, problems } = readMonth("p", t);
  assert.deepEqual(problems, []);
  assert.deepEqual(rows.map((r) => r.id), ["a2", "a1", "a3", "a4"]);
  assert.deepEqual([rows[3].account, rows[3].to, rows[3].amount], ["Main", "Saver", 5000]);
  assert.ok(t.endsWith("|\n"));
});

test("a bar or a line break typed into a name survives", () => {
  const t = addEntry(newMonthText("2026-12", ""), e({ what: "A|B shop", note: "two\nlines" }));
  const r = readMonth("p", t).rows[0];
  assert.equal(r.what, "A|B shop");
  assert.equal(r.note, "two lines");
  assert.equal(r.id, "a1");
});

test("rows typed by hand: other column order, missing columns, links, ->", () => {
  const t = "Some words\n\n| What | Account | Amount | Date |\n|---|---|---|---|\n| Tea | [[Finance/Main\\|Main]] | -2.5 | 2026-12-01 |\n| Move | Main -> Saver | -10 | 2026-12-02 |\n\nMore words\n";
  const { rows, problems } = readMonth("p", t);
  assert.deepEqual(problems, []);
  assert.deepEqual(rows.map((r) => [r.what, r.account, r.to, r.amount]), [["Tea", "Main", null, -250], ["Move", "Main", "Saver", 1000]]);
  const t2 = addEntry(t, e({ date: "2026-12-01" }));
  assert.ok(t2.includes("| Corner shop | Main | -9.95 | 2026-12-01 |"));
  assert.ok(t2.startsWith("Some words") && t2.endsWith("More words\n"));
});

test("rows that can't be read are reported and left as they are", () => {
  let t = addEntry(newMonthText("2026-12", ""), e());
  t = t + "| 10/12/2026 | -5.00 | Wrong date | Food | Main | | | b1 |\n| 2026-12-12 | five | Wrong amount | Food | Main | | | b2 |\n| 2026-12-12 | -5.00 | No account | Food | | | | b3 |\n| 2026-12-12 | -5.00 | For whom | Food | Main | dog | | b4 |\n|  |  |  |  |  |  |  |  |\n";
  const { rows, problems } = readMonth("p", t);
  assert.equal(rows.length, 1);
  assert.equal(problems.length, 4);
  const after = changeEntry(t, rows[0], e({ amount: -1000 }));
  for (const p of problems) assert.ok(after.includes(p.raw));
});

test("changing a line: only that line, found even after it moved, refused if it changed", () => {
  const t = addEntry(addEntry(newMonthText("2026-12", ""), e()), e({ date: "2026-12-12", id: "a2" }));
  const r = readMonth("p", t).rows[1];
  const moved = addEntry(t, e({ date: "2026-12-01", id: "a0" }));
  const out = changeEntry(moved, r, e({ date: "2026-12-12", id: "a2", amount: -1 }));
  assert.deepEqual(readMonth("p", out).rows.map((x) => x.amount), [-995, -995, -1]);
  assert.equal(readMonth("p", changeEntry(out, readMonth("p", out).rows[0], null)).rows.length, 2);
  assert.throws(() => changeEntry(out, r, null), /changed since/);
  assert.equal(changeEntry(changeEntry(t, r, e({ id: "a2", date: "2026-12-12", amount: -7 })), { line: r.line, raw: r.raw.replace("-9.95", "-0.07") }, r), t);
});

test("the same posting from two devices counts once; a copy that differs is flagged", () => {
  const t = addEntry(addEntry(newMonthText("2026-12", ""), e({ id: "bill-x-2026-12-10" })), e({ id: "bill-x-2026-12-10" }));
  const same = dedupe(readMonth("p", t).rows);
  assert.deepEqual([same.rows.length, same.extra.length, same.problems.length], [1, 1, 0]);
  const differs = dedupe(readMonth("p", addEntry(t, e({ id: "bill-x-2026-12-10", amount: -1 }))).rows);
  assert.deepEqual([differs.rows.length, differs.problems.length], [1, 1]);
  const none = dedupe(readMonth("p", addEntry(addEntry(newMonthText("2026-12", ""), e({ id: "" })), e({ id: "" }))).rows);
  assert.equal(none.rows.length, 2);
});

test("budget: read, write back, words around it stay", () => {
  const t = "# Budget\n\nMy notes.\n\n| Category | Kind | Mine | Joint | Subcategories |\n| --- | --- | ---: | ---: | --- |\n| Food | spending | 300 | 200.00 | Groceries, Café |\n| Pay | income |  |  |  |\n\nAfter.\n";
  const cats = readBudget(t);
  assert.deepEqual(cats[0], { name: "Food", kind: "spending", mine: 30000, joint: 20000, subs: ["Groceries", "Café"] });
  assert.equal(cats[1].kind, "income");
  const out = writeBudget(t, [{ ...cats[0], mine: 35000 }, cats[1]]);
  assert.ok(out.startsWith("# Budget\n\nMy notes.\n\n| Category") && out.endsWith("|\n\nAfter.\n"));
  assert.equal(readBudget(out)[0].mine, 35000);
  assert.equal(writeBudget(out, readBudget(out)), out);
  assert.equal(readBudget(writeBudget("# New\n", cats)).length, 2);
});

test("planned costs", () => {
  let t = addPlanned("# Planned\n", { when: "2027-03", amount: 25000, what: "Car service", category: "Transport", done: false });
  t = addPlanned(t, { when: "2027-04-02", amount: 100, what: "Card", category: "", done: true });
  const r = readPlanned("p", t + "| soon | 5 | Vague | | |\n");
  assert.deepEqual(r.planned.map((p) => [p.when, p.amount, p.done]), [["2027-03", 25000, false], ["2027-04-02", 100, true]]);
  assert.equal(r.problems.length, 1);
});

test("cells: escaped bars, empty ones, and a row with no closing bar", () => {
  assert.deepEqual(splitRow("| a \\| b |  | c |"), ["a | b", "", "c"]);
  assert.deepEqual(splitRow("a | b |"), ["a", "b"]);
  assert.deepEqual(splitRow("| a | b"), ["a", "b"]);
  assert.deepEqual(splitRow("| a | |"), ["a", ""]);
});

test("a renamed main category keeps its subcategory, and leaves others alone", async () => {
  const { recategorise } = await import("../src/table");
  const r: [string, string][] = [["Food", "Food & drink"]];
  assert.equal(recategorise("Food", r), "Food & drink");
  assert.equal(recategorise("food / Groceries", r), "Food & drink / Groceries");
  assert.equal(recategorise("Fun", r), null);
  assert.equal(recategorise("", r), null);
});

test("favourites: bought often for the same amount, lately", async () => {
  const { favourites, payees } = await import("../src/payees");
  const { row } = await import("./helpers");
  const rows = [
    row("2026-12-01", -320, { what: "Coffee" }), row("2026-12-03", -320, { what: "Coffee" }), row("2026-12-05", -350, { what: "Coffee" }), row("2026-12-07", -320, { what: "Coffee" }),
    row("2026-12-01", -1000, { what: "Shop" }), row("2026-12-02", -2000, { what: "Shop" }), row("2026-12-03", -3000, { what: "Shop" }),
    row("2026-08-01", -500, { what: "Old" }), row("2026-08-02", -500, { what: "Old" }), row("2026-08-03", -500, { what: "Old" }),
    row("2026-12-01", -999, { what: "Twice" }), row("2026-12-02", -999, { what: "Twice" }),
  ];
  const f = favourites(rows, payees(rows), "2026-12-10");
  assert.deepEqual(f.map((x) => [x.what, x.amount]), [["Coffee", -320]]);
});
