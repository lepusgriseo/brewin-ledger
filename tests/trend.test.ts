import { test } from "node:test";
import assert from "node:assert/strict";
import { trend } from "../src/trend";
import { CATS, IX, row } from "./helpers";

test("trend: a category by month with its subcategories, and a payee", () => {
  const rows = [
    row("2026-10-03", -1000, { category: "Food / Groceries", what: "Corner shop" }),
    row("2026-11-03", -3000, { what: "Corner shop" }),
    row("2026-11-20", 500, { what: "Corner shop" }), // a refund
    row("2026-12-01", -2000, { what: "Bakery" }),
    row("2026-12-02", -999, { category: "Fun" }),
  ];
  const t = trend({ kind: "category", name: "food" }, "2026-12-11", 6, "mine", rows, IX, CATS);
  assert.deepEqual(t.values, [0, 0, 0, 1000, 2500, 2000]);
  assert.equal(t.average, Math.round(5500 / 3));
  assert.deepEqual(t.high, { month: "2026-11", value: 2500 });
  assert.equal(t.rows.length, 4);
  const p = trend({ kind: "payee", name: "corner SHOP" }, "2026-12-11", 6, "mine", rows, IX, CATS);
  assert.deepEqual(p.values.slice(3), [1000, 2500, 0]);
  assert.equal(p.recent, null);
});
