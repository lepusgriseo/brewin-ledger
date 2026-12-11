import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetAt, keepPast, readOther, setMonth } from "../src/budgets";
import { Category, readBudget, writeBudget } from "../src/table";

const cats = (food: number | null, extra: Category[] = []): Category[] => [
  { name: "Food", kind: "spending", mine: food, joint: null, subs: [] },
  { name: "Pay", kind: "income", mine: null, joint: null, subs: [] },
  ...extra,
];
const START = writeBudget("# Budget\n", cats(30000));

test("a change keeps the old budget for the months before", () => {
  const t = writeBudget(keepPast(START, cats(30000), cats(40000), "2026-12", "2026-08"), cats(40000));
  assert.deepEqual(readBudget(t), cats(40000));
  const o = readOther(t);
  assert.equal(o.length, 1);
  assert.equal(budgetAt("2026-11", cats(40000), o)[0].mine, 30000);
  assert.equal(budgetAt("2026-08", cats(40000), o)[0].mine, 30000);
  assert.equal(budgetAt("2026-12", cats(40000), o)[0].mine, 40000);
  // Changed again the same month: still what it was before the first change.
  const t2 = writeBudget(keepPast(t, cats(40000), cats(45000), "2026-12", "2026-08"), cats(45000));
  assert.equal(readOther(t2).length, 1);
  assert.equal(budgetAt("2026-11", cats(45000), readOther(t2))[0].mine, 30000);
  // And again next month: each step back is kept.
  const t3 = writeBudget(keepPast(t2, cats(45000), cats(20000), "2027-01", "2026-08"), cats(20000));
  const o3 = readOther(t3);
  assert.deepEqual([budgetAt("2026-11", cats(20000), o3)[0].mine, budgetAt("2026-12", cats(20000), o3)[0].mine, budgetAt("2027-01", cats(20000), o3)[0].mine], [30000, 45000, 20000]);
});
test("nothing logged before: nothing to keep", () => {
  assert.equal(keepPast(START, cats(30000), cats(40000), "2026-12", "2026-12"), START);
  assert.equal(keepPast(START, cats(30000), cats(40000), "2026-12", null), START);
});
test("a new budget, a new category and a removed one leave earlier months as they were", () => {
  const fun: Category = { name: "Fun", kind: "spending", mine: 5000, joint: null, subs: [] };
  const t = keepPast(START, cats(30000), [cats(30000)[1], fun], "2026-12", "2026-01");
  const o = readOther(t);
  const nov = budgetAt("2026-11", [cats(30000)[1], fun], o);
  assert.equal(nov.find((c) => c.name === "Fun")!.mine, null);
  assert.equal(nov.find((c) => c.name === "Food")!.mine, 30000);
  assert.equal(budgetAt("2026-12", [cats(30000)[1], fun], o).find((c) => c.name === "Food"), undefined);
});
test("renamed: its earlier budget goes under the new name", () => {
  const t = keepPast(START, cats(30000), [{ ...cats(35000)[0], name: "Groceries" }], "2026-12", "2026-01", [["Food", "Groceries"]]);
  assert.equal(readOther(t)[0].category, "Groceries");
});
test("one month only, and the main table is still read first", () => {
  let t = setMonth(START, "2026-12", "Food", 60000, null);
  assert.deepEqual(readBudget(t), cats(30000));
  assert.equal(budgetAt("2026-12", cats(30000), readOther(t))[0].mine, 60000);
  assert.equal(budgetAt("2027-01", cats(30000), readOther(t))[0].mine, 30000);
  t = setMonth(t, "2026-12", "Food", null, null, true);
  assert.equal(readOther(t).length, 0);
  // No budget at all for one month is a choice of its own.
  t = setMonth(t, "2026-12", "Food", null, null);
  assert.equal(budgetAt("2026-12", cats(30000), readOther(t))[0].mine, null);
  t = setMonth(t, "2026-12", "Food", null, null, true);
  // With the main table gone by hand, writing it puts it back above the other months.
  const bare = t.replace(/\| Category[\s\S]*?\n\n/, "");
  assert.deepEqual(readBudget(writeBudget(setMonth(bare, "2026-12", "Food", 1000, null), cats(30000))), cats(30000));
});
