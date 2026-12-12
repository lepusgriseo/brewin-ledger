import { test } from "node:test";
import assert from "node:assert/strict";
import { monthReview } from "../src/review";
import { CATS, IX, row } from "./helpers";

test("review: kept and rate, changes against the usual, biggest costs, price rises", () => {
  const rows = [
    ...["2026-08", "2026-09", "2026-10"].flatMap((m) => [row(`${m}-01`, 200000, { category: "Pay" }), row(`${m}-03`, -10000), row(`${m}-05`, -999, { what: "Streamer", category: "Fun" })]),
    row("2026-11-01", 200000, { category: "Pay" }),
    row("2026-11-03", -40000), // Food up from 100 to 400
    row("2026-11-05", -1199, { what: "streamer", category: "Fun" }),
  ];
  const r = monthReview("2026-11", "mine", rows, IX, () => CATS);
  assert.deepEqual([r.income, r.spent, r.kept, r.rate], [200000, 41199, 158801, 79]);
  assert.equal(r.before.rate, 95);
  assert.deepEqual(r.changes, [{ name: "Food", now: 40000, usual: 10000 }]);
  assert.equal(r.biggest[0].amount, -40000);
  assert.deepEqual(r.rises, [{ what: "streamer", date: "2026-11-05", was: 999, now: 1199 }]);
  // The first month logged has nothing to compare with.
  assert.deepEqual(monthReview("2026-08", "mine", rows, IX, () => CATS).changes, []);
});
