import { test } from "node:test";
import assert from "node:assert/strict";
import { toCheck, weeklyDue } from "../src/weekly";
import { acc } from "./helpers";

test("the weekly check is due on Sunday, or after a week without it", () => {
  assert.equal(weeklyDue("", "2026-12-13"), true); // a Sunday
  assert.equal(weeklyDue("", "2026-12-10"), true); // never done
  assert.equal(weeklyDue("2026-12-13", "2026-12-13"), false);
  assert.equal(weeklyDue("2026-12-12", "2026-12-13"), false); // done on Saturday
  assert.equal(weeklyDue("2026-12-06", "2026-12-10"), false);
  assert.equal(weeklyDue("2026-12-06", "2026-12-13"), true);
  assert.equal(weeklyDue("2026-12-01", "2026-12-10"), true);
});
test("balances to check: not lately, not pots, typed or other people's", () => {
  const list = [
    acc("Main", { checked: "2026-12-01" }),
    acc("Fresh", { checked: "2026-12-09" }),
    acc("Never"),
    acc("Pot", { potOf: "Main" }),
    acc("House", { typed: true, values: [{ date: "2026-01-01", amount: 1 }] }),
    acc("Sam's", { owner: "other" }),
    acc("Gone", { closed: true }),
  ];
  assert.deepEqual(toCheck(list, "2026-12-10").map((a) => a.name), ["Main", "Never"]);
});
