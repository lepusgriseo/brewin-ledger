import { test } from "node:test";
import assert from "node:assert/strict";
import type { Disposal, Lot } from "../src/metals";
import { holdingGroups, metalTotals, sortLines } from "../src/metalHoldings";

const lot = (o: Partial<Lot> = {}): Lot => ({
  path: "L/x.md", id: "a", date: "2023-06-26", metal: "gold", form: "coin", product: "Gold Britannia 1oz", year: null, quantity: 3, grossWeight: 1, weightUnit: "ozt", fineness: 1,
  pricePaidTotal: 480000, currency: "GBP", vatPaid: 0, spotAtPurchase: null, dealer: "", orderRef: "", serial: "", storage: "", cgtExempt: true, cgtGuessed: false, notes: "", invoices: [], payment: null, ...o,
});
const sale = (o: Partial<Disposal> = {}): Disposal => ({ path: "S/x.md", id: "d1", sale: "s1", date: "2026-01-10", lotId: "a", quantity: 1, proceedsTotal: 200000, fees: 0, buyer: "", notes: "", payment: null, ...o });

const lots = [
  lot(),
  lot({ id: "b", date: "2024-01-01", product: "gold britannia 1OZ", quantity: 1, pricePaidTotal: 170000, spotAtPurchase: 160000 }),
  lot({ id: "c", metal: "silver", product: "Silver bar 1kg", form: "bar", quantity: 1, grossWeight: 1000, weightUnit: "g", fineness: 0.999, pricePaidTotal: 90000 }),
  lot({ id: "d", metal: "silver", product: "Silver Britannia 1oz", quantity: 10, fineness: 0.999, pricePaidTotal: 30000, spotAtPurchase: 2500 }),
];

test("held metal: by metal in order, then product; names differing in capitals are one product", () => {
  const g = holdingGroups(lots, [sale()]);
  assert.deepEqual(g.map((x) => x.metal), ["gold", "silver"]);
  assert.deepEqual(g[0].lines.map((l) => [l.product, l.quantity, l.lots.length]), [["Gold Britannia 1oz", 3, 2]]);
  // 2 of the first lot left: 320000 of its 480000, plus the second lot's 170000.
  assert.equal(g[0].lines[0].cost, 490000);
  assert.equal(g[0].cost, 490000);
  assert.equal(g[0].lines[0].perOzt, Math.round(490000 / 3));
  assert.equal(g[1].lines.length, 2);
  assert.ok(Math.abs(g[1].ozt - (1000 / 31.1034768 * 0.999 + 9.99)) < 1e-9);
});

test("premium: only from lots with the day's spot, and it says how many", () => {
  const gold = holdingGroups(lots, [sale()])[0].lines[0];
  // Lot b: 170000 paid for 1 ozt at 160000.
  assert.equal(gold.premiumFrom, 1);
  assert.ok(Math.abs(gold.premium! - 10000 / 160000) < 1e-12);
  const bar = holdingGroups(lots, [])[1].lines.find((l) => l.product === "Silver bar 1kg")!;
  assert.equal(bar.premium, null);
  assert.equal(bar.premiumFrom, 0);
});

test("sorting: names A–Z, figures biggest first, blanks last", () => {
  const silver = holdingGroups(lots, [])[1].lines;
  assert.deepEqual(sortLines(silver, "product").map((l) => l.product), ["Silver bar 1kg", "Silver Britannia 1oz"]);
  assert.deepEqual(sortLines(silver, "quantity").map((l) => l.product), ["Silver Britannia 1oz", "Silver bar 1kg"]);
  assert.deepEqual(sortLines(silver, "premium").map((l) => l.product), ["Silver Britannia 1oz", "Silver bar 1kg"]);
  assert.deepEqual(sortLines(silver, "cost").map((l) => l.product), ["Silver bar 1kg", "Silver Britannia 1oz"]);
});

test("on a day: lots bought after it and sales after it don't count; all sold leaves nothing", () => {
  assert.equal(holdingGroups(lots, [sale()], "2023-12-31")[0].lines[0].quantity, 3);
  assert.equal(holdingGroups(lots, [sale()], "2023-12-31")[0].lines[0].lots.length, 1);
  assert.deepEqual(holdingGroups([lot()], [sale({ quantity: 3 })]), []);
});

test("the totals: cost of what's held, and gains on what was sold", () => {
  const t = metalTotals(lots, [sale(), sale({ id: "d2", sale: "s2", lotId: "c", proceedsTotal: 80000 })]);
  assert.equal(t.cost, 490000 + 30000);
  assert.equal(t.items, 3 + 10);
  // Coin: 200000 − 160000; bar: 80000 − 90000.
  assert.equal(t.realised, 40000 - 10000);
  assert.equal(t.sales, 2);
  assert.deepEqual(metalTotals([], []), { cost: 0, items: 0, realised: 0, sales: 0, melt: 0, unpriced: [] });
});
