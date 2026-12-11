import { test } from "node:test";
import assert from "node:assert/strict";
import { carriedInto, readCarry, setCarry, withCarried } from "../src/carry";
import { readBudget } from "../src/table";
import { CATS, IX, row } from "./helpers";

const BUDGET = "# Budget\n\n| Category | Mine | Joint |\n| --- | ---: | ---: |\n| Food | 300.00 | 200.00 |\n";

test("carry rules round trip, keep where they started, and leave the budget table alone", () => {
  let t = setCarry(BUDGET, [{ category: "Food", mode: "both" }, { category: "Fun", mode: null }], "2026-10");
  assert.deepEqual(readCarry(t).map((r) => [r.category, r.mode, r.from]), [["Food", "both", "2026-10"]]);
  t = setCarry(t, [{ category: "Groceries", was: "Food", mode: "left" }, { category: "Subscriptions", mode: "over" }], "2026-12");
  assert.deepEqual(readCarry(t).map((r) => [r.category, r.mode, r.from]), [["Groceries", "left", "2026-10"], ["Subscriptions", "over", "2026-12"]]);
  assert.deepEqual(readBudget(t).map((c) => c.name), ["Food"]);
  t = setCarry(t, [{ category: "Groceries", mode: null }, { category: "Subscriptions", mode: null }], "2026-12");
  assert.equal(readCarry(t).length, 0);
});

test("carried: both ways, only left, only over, from the month it started", () => {
  const rows = [
    row("2026-09-10", -50000), // before it started: not counted
    row("2026-10-05", -25000), // Food mine: 300 budget, 250 spent → 50 left
    row("2026-11-05", -40000), // 300 + 50 = 350, 400 spent → 50 over
    row("2026-10-07", -500, { category: "Subscriptions" }), // 20 budget → 15 left
    row("2026-11-07", -4000, { category: "Subscriptions" }), // 20 budget → 20 over
  ];
  const base = () => CATS;
  const both = carriedInto("2026-12", readCarry(setCarry(BUDGET, [{ category: "Food", mode: "both" }], "2026-10")), rows, IX, base);
  // Joint: 200 a month, nothing spent from a joint account: 400 carried.
  assert.deepEqual(both.get("food"), { mine: -5000, joint: 40000 });
  const left = carriedInto("2026-12", readCarry(setCarry(BUDGET, [{ category: "Food", mode: "left" }], "2026-10")), rows, IX, base);
  assert.deepEqual(left.get("food"), { mine: 0, joint: 40000 });
  const over = carriedInto("2026-12", readCarry(setCarry(BUDGET, [{ category: "Subscriptions", mode: "over" }], "2026-10")), rows, IX, base);
  assert.deepEqual(over.get("subscriptions"), { mine: -2000, joint: 0 });
  assert.equal(carriedInto("2026-10", readCarry(setCarry(BUDGET, [{ category: "Food", mode: "both" }], "2026-10")), rows, IX, base).size, 0);
  const cats = withCarried(CATS, both);
  assert.deepEqual([cats[0].mine, cats[0].joint, cats[1].mine], [25000, 60000, null]);
});
