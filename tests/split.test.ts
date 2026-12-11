import { test } from "node:test";
import assert from "node:assert/strict";
import { leftOver, partsOf, splitBase, splitEntries } from "../src/split";
import { row } from "./helpers";

test("parts share an ID stem and the first keeps the receipts", () => {
  const e = { date: "2026-12-05", amount: -4520, what: "Big shop", category: "Food", account: "Main", to: null, for: "" as const, note: "", id: "x", receipts: ["r.jpg"] };
  const out = splitEntries(e, "abc", [{ category: "Food", amount: 3000 }, { category: "Home", amount: 1520 }]);
  assert.deepEqual(out.map((x) => [x.id, x.category, x.amount, x.receipts ?? null]), [["abc~1", "Food", -3000, ["r.jpg"]], ["abc~2", "Home", -1520, null]]);
  assert.equal(splitBase("abc~2"), "abc");
  assert.equal(splitBase("bill-phone-2026-12-01"), null);
});
test("what's left to split, and the parts found in order", () => {
  assert.equal(leftOver(4520, [3000, null]), 1520);
  assert.equal(leftOver(4520, [3000, 2000]), -480);
  const rows = [row("2026-12-05", -1520, { id: "abc~2" }), row("2026-12-05", -3000, { id: "abc~1" }), row("2026-12-05", -99, { id: "other" })];
  assert.deepEqual(partsOf(rows[0], rows).map((r) => r.id), ["abc~1", "abc~2"]);
  assert.deepEqual(partsOf(rows[2], rows).map((r) => r.id), ["other"]);
});
