import { test } from "node:test";
import assert from "node:assert/strict";
import { renewalTask, renewalsDue } from "../src/renewals";
import { billFm, billFrom } from "../src/records";
import { bill } from "./helpers";

test("contracts warn a month ahead, trials a week, and stay a week after", () => {
  const phone = bill("Phone", { renews: "2027-01-05" });
  const tv = bill("TV app", { renews: "2026-12-20", trial: true });
  const gym = bill("Gym", { renews: "2026-12-01" });
  const old = bill("Old", { renews: "2026-11-01" });
  assert.deepEqual(renewalsDue([phone, tv, gym, old], "2026-12-11").map((r) => [r.bill.name, r.days]), [["Phone", 25]]);
  assert.deepEqual(renewalsDue([tv, gym], "2026-12-13").map((r) => [r.bill.name, r.days]), [["TV app", 7]]);
  assert.deepEqual(renewalsDue([gym], "2026-12-08").map((r) => r.days), [-7]);
  const t = renewalTask({ date: "2027-01-05", trial: false }, "2026-12-11");
  assert.deepEqual([t.scheduled, t.due], ["2026-12-11", "2027-01-05"]);
  assert.ok(!/Phone/.test(JSON.stringify(t)));
});
test("renewal dates read back", () => {
  const b = bill("TV app", { renews: "2026-12-20", trial: true });
  assert.deepEqual(billFrom(b.path, b.name, billFm(b)).bill, b);
});
