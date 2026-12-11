import { test } from "node:test";
import assert from "node:assert/strict";
import { monthlySpending, sortGoals, targetOf } from "../src/goals";
import { goalFm, goalFrom } from "../src/records";
import { CATS, IX, row } from "./helpers";

const G = { path: "G/x.md", name: "x", target: 0, by: null, accounts: ["Saver"], active: true, done: null, order: null, months: null };
test("goals: order, finished last, months-of-spending target, read back", () => {
  const list = [{ ...G, name: "B", order: 2 }, { ...G, name: "Done", order: 0, done: "2026-12-01" }, { ...G, name: "A", order: 1 }, { ...G, name: "C" }];
  assert.deepEqual(sortGoals(list).map((g) => g.name), ["A", "B", "C", "Done"]);
  const rows = [row("2026-10-05", -100000), row("2026-11-05", -200000), row("2026-09-05", -1)];
  assert.equal(monthlySpending(["2026-11", "2026-10"], rows, IX, CATS), 150000);
  const e = { ...G, name: "Emergency fund", months: 3, target: 450000, order: 1 };
  assert.equal(targetOf(e, 150000), 450000);
  assert.equal(targetOf({ ...e, months: null, target: 99 }, 150000), 99);
  assert.deepEqual(goalFrom(e.path, e.name, goalFm(e)).goal, e);
  const paused = { ...G, name: "p", target: 5000, active: false, done: "2026-12-11" };
  assert.deepEqual(goalFrom(paused.path, paused.name, goalFm(paused)).goal, paused);
});
