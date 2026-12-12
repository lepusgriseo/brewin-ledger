import { test } from "node:test";
import assert from "node:assert/strict";
import type { Disposal, Lot } from "../src/metals";
import { NO_FILTER, NO_PLACE, allocation, costSteps, filterChoices, isFiltered, matchesFilter, recentActivity, storageSummary, validFilter } from "../src/metalBreakdown";
import { salesOf } from "../src/metalSales";
import { dayNumber, stepPath } from "../src/chartGeometry";

const lot = (o: Partial<Lot> = {}): Lot => ({
  path: "L/a.md", id: "a", date: "2023-06-26", metal: "gold", form: "coin", product: "Gold Britannia 1oz", year: null, quantity: 2, grossWeight: 1, weightUnit: "ozt", fineness: 1,
  pricePaidTotal: 300000, currency: "GBP", vatPaid: 0, spotAtPurchase: null, dealer: "", orderRef: "", serial: "", storage: "Home safe", cgtExempt: true, cgtGuessed: false, notes: "", invoices: [], payment: null, ...o,
});
const sold = (o: Partial<Disposal> = {}): Disposal => ({ path: "S/x.md", id: "s1-1", sale: "s1", date: "2025-03-01", lotId: "a", quantity: 1, proceedsTotal: 200000, fees: 0, buyer: "", notes: "", payment: null, ...o });
const A = lot();
const B = lot({ id: "b", date: "2024-01-10", metal: "silver", form: "bar", product: "Silver bar 1kg", quantity: 1, grossWeight: 1000, weightUnit: "g", pricePaidTotal: 80000, storage: "bank box", cgtExempt: false });
const C = lot({ id: "c", date: "2024-05-05", product: "Gold Sovereign", quantity: 4, pricePaidTotal: 160000, storage: "" });

test("filters: by metal, form, place (or none) and CGT; choices only from what's held", () => {
  assert.equal(isFiltered(NO_FILTER), false);
  assert.deepEqual([A, B, C].filter((l) => matchesFilter(l, { ...NO_FILTER, metal: "gold" })).map((l) => l.id), ["a", "c"]);
  assert.deepEqual([A, B, C].filter((l) => matchesFilter(l, { ...NO_FILTER, storage: "HOME SAFE " })).map((l) => l.id), ["a"]);
  assert.deepEqual([A, B, C].filter((l) => matchesFilter(l, { ...NO_FILTER, storage: NO_PLACE })).map((l) => l.id), ["c"]);
  assert.deepEqual([A, B, C].filter((l) => matchesFilter(l, { ...NO_FILTER, cgt: "chargeable", form: "bar" })).map((l) => l.id), ["b"]);
  const ch = filterChoices([A, B, C], [sold({ quantity: 2 })]);
  assert.deepEqual(ch, { metal: ["gold", "silver"], form: ["coin", "bar"], storage: ["bank box"], noPlace: true, cgt: ["exempt", "chargeable"] });
  // A filter on something no longer held is dropped.
  assert.deepEqual(validFilter({ metal: "platinum", form: "bar", storage: "Home safe", cgt: "exempt" }, ch), { metal: "", form: "bar", storage: "", cgt: "exempt" });
});

test("allocation: by melt when every metal has a price, else all at cost", () => {
  const spot = { gold: 200000, silver: 2500 };
  const m = allocation([A, B], [sold()], spot);
  // 1 ozt gold left = 200000; 1000 g silver = 32.1507 ozt × 2500 = 80377.
  assert.equal(m.by, "melt");
  assert.deepEqual(m.parts.map((p) => [p.metal, p.value]), [["gold", 200000], ["silver", 80377]]);
  assert.ok(Math.abs(m.parts[0].share + m.parts[1].share - 1) < 1e-9);
  const c = allocation([A, B], [sold()], { gold: 200000 });
  assert.equal(c.by, "cost");
  assert.deepEqual(c.parts.map((p) => p.value), [150000, 80000]);
  assert.deepEqual(allocation([], [], spot).parts, []);
});

test("cost basis steps: each purchase and sale day, then today", () => {
  assert.deepEqual(costSteps([A, B, C], [sold()], "2026-12-10"), [
    { date: "2023-06-26", value: 300000 },
    { date: "2024-01-10", value: 380000 },
    { date: "2024-05-05", value: 540000 },
    { date: "2025-03-01", value: 390000 },
    { date: "2026-12-10", value: 390000 },
  ]);
  assert.deepEqual(costSteps([], [], "2026-12-10"), []);
});

test("storage: items, cost and melt per place; unset last; melt empty without a price", () => {
  const s = storageSummary([A, B, C], [sold()], { gold: 200000, silver: 2500 });
  assert.deepEqual(s.map((p) => [p.place, p.items, p.cost, p.melt, p.exempt]), [
    ["Home safe", 1, 150000, 200000, 1],
    ["bank box", 1, 80000, 80377, 0],
    ["", 4, 160000, 800000, 4],
  ]);
  assert.equal(storageSummary([B], [], { gold: 1 })[0].melt, null);
});

test("recent activity: purchases and sales interleaved, newest first, capped", () => {
  const r = recentActivity([A, B, C], salesOf([A, B, C], [sold()]), 3);
  assert.deepEqual(r.map((x) => [x.kind, x.date]), [["sold", "2025-03-01"], ["bought", "2024-05-05"], ["bought", "2024-01-10"]]);
});

test("step path and day numbers", () => {
  assert.equal(stepPath([{ x: 0, y: 10 }, { x: 5, y: 4 }, { x: 9.123, y: 4 }]), "M0,10H5V4H9.12V4");
  assert.equal(dayNumber("1970-01-02"), 1);
  assert.equal(dayNumber("2024-03-01") - dayNumber("2024-02-28"), 2);
});
