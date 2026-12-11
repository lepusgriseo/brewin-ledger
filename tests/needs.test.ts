import { test } from "node:test";
import assert from "node:assert/strict";
import { readNeeds, readRule, setNeeds, split } from "../src/needs";
import { readBudget } from "../src/table";
import { readCarry, setCarry } from "../src/carry";

const BUDGET = "# Budget\n\n| Category | Mine | Joint |\n| --- | ---: | ---: |\n| Food | 300.00 | 200.00 |\n";
test("needs and wants round trip beside the other tables", () => {
  let t = setCarry(BUDGET, [{ category: "Food", mode: "both" }], "2026-12");
  t = setNeeds(t, [{ category: "Food", is: "need" }, { category: "Fun", is: "want" }, { category: "Gifts", is: null }]);
  assert.deepEqual(readNeeds(t).map((r) => [r.category, r.is]), [["Food", "need"], ["Fun", "want"]]);
  assert.equal(readCarry(t).length, 1);
  assert.deepEqual(readBudget(t).map((c) => c.name), ["Food"]);
  t = setNeeds(t, [{ category: "Going out", was: "Fun", is: "want" }, { category: "Food", is: null }]);
  assert.deepEqual(readNeeds(t).map((r) => [r.category, r.is]), [["Going out", "want"]]);
});
test("split against what came in", () => {
  const s = split(200000, [{ name: "Rent", spent: 90000, budget: null }, { name: "Fun", spent: 30000, budget: null }, { name: "Gifts", spent: 10000, budget: null }], [{ category: "rent", is: "need", line: 0, raw: "" }, { category: "Fun", is: "want", line: 0, raw: "" }]);
  assert.deepEqual([s.needs, s.wants, s.unsorted, s.kept, s.unsortedNames], [90000, 30000, 10000, 70000, ["Gifts"]]);
  assert.deepEqual(s.pct, { needs: 45, wants: 15, unsorted: 5, kept: 35 });
  assert.equal(split(0, [], []).pct, null);
  assert.deepEqual(readRule("50/30/20"), [50, 30, 20]);
  assert.equal(readRule("50/30/30"), null);
});
