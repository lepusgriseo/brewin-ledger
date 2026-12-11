import { test } from "node:test";
import assert from "node:assert/strict";
import { asTag, readTagBudgets, recentTags, setTagBudget, tagTotals, tagsIn, withTag } from "../src/tags";
import { readBudget, writeBudget } from "../src/table";
import { CATS, IX, row } from "./helpers";
import { incomeNames } from "../src/ledger";

test("tags in a note, added and taken out", () => {
  assert.deepEqual(tagsIn("dinner #paris-trip with #Sam and #paris-trip"), ["paris-trip", "Sam"]);
  assert.deepEqual(tagsIn("no tags, or a # alone, or c#sharp"), []);
  assert.equal(withTag("dinner", "paris-trip", true), "dinner #paris-trip");
  assert.equal(withTag("dinner #paris-trip", "Paris-Trip", true), "dinner #paris-trip");
  assert.equal(withTag("dinner #paris-trip out", "paris-trip", false), "dinner out");
  assert.equal(asTag("#House move 2027!"), "House-move-2027");
});
test("a tag's total, across categories, yours only", () => {
  const rows = [
    row("2026-12-01", -10000, { category: "Food", note: "#paris" }),
    row("2026-12-02", -5000, { category: "Fun", note: "museum #Paris" }),
    row("2026-12-03", -999, { category: "Fun" }),
    row("2026-12-04", -2000, { category: "Food", account: "House", note: "#paris" }),
  ];
  const [t] = tagTotals(rows, IX, incomeNames(CATS));
  assert.equal(t.spent, 15000);
  assert.equal(t.entries, 3);
  assert.deepEqual(t.byCategory, [{ name: "Food", spent: 10000 }, { name: "Fun", spent: 5000 }]);
  assert.deepEqual([t.from, t.to], ["2026-12-01", "2026-12-04"]);
  assert.deepEqual(recentTags(rows, "2026-12-02"), ["Paris"]);
});
test("tag budgets live in Budget.md without disturbing the categories", () => {
  let t = writeBudget("# Budget\n", CATS);
  t = setTagBudget(t, "paris", 60000);
  t = setTagBudget(t, "move", 150000);
  assert.deepEqual(readBudget(t), CATS);
  assert.deepEqual(readTagBudgets(t).map((x) => [x.tag, x.budget]), [["paris", 60000], ["move", 150000]]);
  t = setTagBudget(t, "Paris", null);
  assert.deepEqual(readTagBudgets(t).map((x) => x.tag), ["move"]);
});
