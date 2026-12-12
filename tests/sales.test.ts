import { test } from "node:test";
import assert from "node:assert/strict";
import type { Disposal, Lot } from "../src/metals";
import { previewSale, salesOf, sellable, shareOut, sourcesFor, taxYearGains } from "../src/metalSales";
import { disposalFm, disposalFrom } from "../src/metalRecords";

const lot = (o: Partial<Lot> = {}): Lot => ({
  path: "L/a.md", id: "a", date: "2023-06-26", metal: "gold", form: "coin", product: "Gold Britannia 1oz", year: null, quantity: 3, grossWeight: 1, weightUnit: "ozt", fineness: 0.9999,
  pricePaidTotal: 480000, currency: "GBP", vatPaid: 0, spotAtPurchase: null, dealer: "", orderRef: "", serial: "", storage: "", cgtExempt: true, cgtGuessed: false, notes: "", invoices: [], payment: null, ...o,
});
const sold = (o: Partial<Disposal> = {}): Disposal => ({ path: "S/x.md", id: "s1-1", sale: "s1", date: "2026-01-10", lotId: "a", quantity: 1, proceedsTotal: 200000, fees: 0, buyer: "", notes: "", payment: null, ...o });
const A = lot();
const B = lot({ id: "b", path: "L/b.md", date: "2024-02-01", quantity: 2, pricePaidTotal: 340000, cgtExempt: false });
const C = lot({ id: "c", path: "L/c.md", product: "Silver bar 1kg", metal: "silver", quantity: 1, pricePaidTotal: 90000, cgtExempt: false });

test("shared out to the penny: the parts always add up", () => {
  assert.deepEqual(shareOut(1000, [1, 1, 1]), [333, 334, 333]);
  assert.deepEqual(shareOut(600000, [3, 1]), [450000, 150000]);
  assert.deepEqual(shareOut(5, [0, 2]), [0, 5]);
  assert.deepEqual(shareOut(500, []), []);
  for (const [t, q] of [[99999, [7, 3, 11]], [1, [1, 1, 1]], [0, [2, 2]]] as [number, number[]][]) assert.equal(shareOut(t, q).reduce((s, x) => s + x, 0), t);
});

test("what can be sold on a day: bought by then, with some left", () => {
  assert.deepEqual(sellable([A, B, C], [sold()], "2026-12-12"), [{ product: "Gold Britannia 1oz", quantity: 4 }, { product: "Silver bar 1kg", quantity: 1 }]);
  assert.deepEqual(sellable([A, B, C], [], "2023-12-31"), [{ product: "Gold Britannia 1oz", quantity: 3 }, { product: "Silver bar 1kg", quantity: 1 }]);
  assert.deepEqual(sourcesFor([B, A, C], [sold()], "gold britannia 1OZ", "2026-12-12").map((s) => [s.lot.id, s.left]), [["a", 2], ["b", 2]]);
  assert.deepEqual(sourcesFor([A, B], [sold({ quantity: 3 })], "Gold Britannia 1oz", "2026-12-12").map((s) => s.lot.id), ["b"]);
});

test("a sale before it's saved: shares, costs after what's sold, gain, and the exempt part apart", () => {
  // 3 items for 600000 (fees 3000): 2 from A (one already sold), 1 from B.
  const pv = previewSale([{ lot: A, quantity: 2 }, { lot: B, quantity: 1 }, { lot: C, quantity: 0 }], 600000, 3000, [sold()]);
  assert.deepEqual(pv.parts.map((p) => [p.lot.id, p.proceeds, p.fees, p.cost, p.gain, p.exempt]), [["a", 400000, 2000, 320000, 80000, true], ["b", 200000, 1000, 170000, 30000, false]]);
  assert.equal(pv.gain, 110000);
  assert.equal(pv.chargeable, 30000);
});

test("saved sales put back together, newest first, with their gains", () => {
  const ds = [sold(), sold({ id: "s2-1", sale: "s2", date: "2026-05-01", lotId: "a", quantity: 1, proceedsTotal: 150000, payment: "p9" }), sold({ id: "s2-2", sale: "s2", date: "2026-05-01", lotId: "b", quantity: 1, proceedsTotal: 150000, fees: 500, payment: "p9" })];
  const s = salesOf([A, B, C], ds);
  assert.deepEqual(s.map((x) => [x.sale, x.quantity, x.received, x.fees, x.gain, x.chargeable, x.payment]), [["s2", 2, 300000, 500, -10000 - 20000, -20000, "p9"], ["s1", 1, 200000, 0, 40000, 0, null]]);
  assert.deepEqual(s[0].parts.map((p) => p.lot.id), ["a", "b"]);
  // UK tax year: 6 April to 5 April.
  const y = taxYearGains(s, "2026-12-12");
  assert.equal(y.label, "2026/27");
  assert.deepEqual([y.chargeable, y.exempt, y.sales], [-20000, -10000, 1]);
  assert.equal(taxYearGains(s, "2026-02-01").sales, 1);
});

test("a sale note keeps the move its money came in by", () => {
  const { path: _p, ...d } = sold({ payment: "pay7", buyer: "A Dealer" });
  const back = disposalFrom("S/x.md", JSON.parse(JSON.stringify(disposalFm(d, "2023-06-26 Gold Britannia 1oz"))));
  assert.equal(back.disposal?.payment, "pay7");
  assert.equal(disposalFrom("S/x.md", { ...disposalFm({ ...d, payment: null }, "x") }).disposal?.payment, null);
});
