import { test } from "node:test";
import assert from "node:assert/strict";
import { byPot, setAsides } from "../src/setaside";
import { bill } from "./helpers";

test("set aside: monthly figure, what should be put by now, grouped by pot", () => {
  const car = bill("Car insurance", { amount: 60000, every: { n: 1, unit: "year" }, starts: "2026-03-31", lastPosted: "2026-03-31", setAside: "Bills pot" });
  const tv = bill("TV licence", { amount: 17450, every: { n: 1, unit: "year" }, starts: "2027-01-10", lastPosted: null });
  const water = bill("Water", { amount: 9000, every: { n: 3, unit: "month" }, starts: "2026-11-30", lastPosted: "2026-11-30", setAside: "bills pot" });
  const gym = bill("Gym", { amount: 3000 });
  const s = setAsides([car, tv, water, gym], "2026-12-11");
  assert.deepEqual(s.map((x) => [x.bill.name, x.perMonth, x.next]), [["TV licence", 1454, "2027-01-10"], ["Water", 3000, "2027-02-28"], ["Car insurance", 5000, "2027-03-31"]]);
  // Car: 255 of 365 days gone since 31 Mar.
  assert.equal(s.find((x) => x.bill.name === "Car insurance")!.shouldHave, Math.round((60000 * 255) / 365));
  // Water: from 30 Nov (Feb has no 30th, so the next is the 28th) — 11 of 90 days.
  assert.equal(s.find((x) => x.bill.name === "Water")!.shouldHave, Math.round((9000 * 11) / 90));
  const g = byPot(s);
  assert.deepEqual(g.map((x) => [x.pot.toLowerCase(), x.items.length, x.perMonth]), [["bills pot", 2, 8000], ["", 1, 1454]]);
});
