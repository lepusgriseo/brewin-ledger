import { test } from "node:test";
import assert from "node:assert/strict";
import { addNotBill, findRepeats, readNotBills } from "../src/repeats";
import { bill, row } from "./helpers";

test("repeats: steady gaps and amounts, not bills already, not dismissed, not long gone", () => {
  const rows = [
    ...["2026-09-03", "2026-10-02", "2026-11-03", "2026-12-02"].map((d) => row(d, -999, { what: "Music app" })),
    ...["2026-11-12", "2026-11-19", "2026-11-26", "2026-12-03", "2026-12-10"].map((d, i) => row(d, -(450 + i * 10), { what: "Window cleaner" })),
    ...["2026-10-01", "2026-10-09", "2026-11-20"].map((d) => row(d, -500, { what: "Cafe" })),
    ...["2026-10-01", "2026-11-01", "2026-12-01"].map((d, i) => row(d, -(1000 + i * 900), { what: "Fuel" })),
    ...["2026-10-05", "2026-11-05", "2026-12-05"].map((d) => row(d, -1500, { what: "Gym" })),
    ...["2026-06-01", "2026-07-01", "2026-08-01"].map((d) => row(d, -700, { what: "Old club" })),
  ];
  const r = findRepeats(rows, [bill("Gym")], [], "2026-12-11");
  assert.deepEqual(r.map((x) => [x.what, x.every.unit, x.every.n, x.last.date]), [["Window cleaner", "week", 1, "2026-12-10"], ["Music app", "month", 1, "2026-12-02"]]);
  assert.deepEqual(findRepeats(rows, [bill("Gym")], ["music APP"], "2026-12-11").map((x) => x.what), ["Window cleaner"]);
});
test("not bills kept as a table", () => {
  let t = "# Budget\n";
  t = addNotBill(addNotBill(t, "Cafe"), "Window cleaner");
  assert.deepEqual(readNotBills(addNotBill(t, "cafe")), ["Cafe", "Window cleaner"]);
});
