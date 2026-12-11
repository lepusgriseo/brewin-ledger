import { test } from "node:test";
import assert from "node:assert/strict";
import { headingOver } from "../src/pace";
import { CATS, IX, bill, row } from "./helpers";

test("pace: heading over at this rate, bills still to come included, not yet over", () => {
  // Food: 300 a month. 140 spent by the 10th: 14 a day → about 434 by the 31st.
  const rows = [row("2026-12-02", -7000), row("2026-12-09", -7000), row("2026-12-11", -9999)];
  const p = headingOver("2026-12-10", "mine", rows, IX, CATS, []);
  assert.deepEqual(p.map((x) => [x.category, x.spent, x.projected, x.overOn]), [["Food", 14000, 43400, "2026-12-22"]]);
  // Too early in the month to say.
  assert.equal(headingOver("2026-12-04", "mine", rows, IX, CATS, []).length, 0);
  // Subscriptions: 20 a month, 5 spent by a bill, 18 still to come on the 20th: heading over that day.
  const sub = bill("Box", { amount: 1800, starts: "2026-01-20", category: "Subscriptions", lastPosted: "2026-11-20" });
  const posted = row("2026-12-05", -500, { category: "Subscriptions", id: "bill-x" });
  const q = headingOver("2026-12-10", "mine", [posted], IX, CATS, [sub]);
  assert.deepEqual(q.map((x) => [x.category, x.projected, x.overOn]), [["Subscriptions", 2300, "2026-12-20"]]);
  // Already over: not "heading" anywhere.
  assert.equal(headingOver("2026-12-10", "mine", [row("2026-12-05", -31000)], IX, CATS, []).length, 0);
});
