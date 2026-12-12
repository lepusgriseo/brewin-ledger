import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Disposal, Lot, TROY_OUNCE_GRAMS, allocate, cgtGuess, checkDisposal, checkLot, costHeld, costOfItems, fineOzt, holdings, leftOf, meltValue, metalProblems, premium, premiumPaid, realisedFor, toGrams, toOzt,
} from "../src/metals";
import { disposalFm, disposalFrom, lotFm, lotFrom, lotName } from "../src/metalRecords";
import { accountFm, accountFrom } from "../src/records";
import { balance, canSplit, isSetUp, worthOverTime } from "../src/ledger";
import { yaml } from "../src/yaml";
import { acc } from "./helpers";

const lot = (o: Partial<Lot> = {}): Lot => ({
  path: "L/x.md", id: "lot1", date: "2023-06-26", metal: "gold", form: "coin", product: "Gold Britannia 1oz", year: 2023, quantity: 1, grossWeight: 1, weightUnit: "ozt",
  fineness: 0.9999, pricePaidTotal: 160000, currency: "GBP", vatPaid: 0, spotAtPurchase: null, dealer: "A Dealer", orderRef: "", serial: "", storage: "Safe", cgtExempt: true, cgtGuessed: false, notes: "", invoices: [], payment: null, ...o,
});
const sale = (o: Partial<Disposal> = {}): Disposal => ({ path: "S/x.md", id: "d1", sale: "s1", date: "2027-01-10", lotId: "lot1", quantity: 1, proceedsTotal: 100000, fees: 0, buyer: "", notes: "", payment: null, ...o });
const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

test("the troy ounce, defined once and used both ways", () => {
  assert.equal(TROY_OUNCE_GRAMS, 31.1034768);
  assert.equal(toOzt(31.1034768, "g"), 1);
  assert.equal(toGrams(1, "ozt"), 31.1034768);
  // Stored as typed: a weight in troy ounces is never passed through grams.
  assert.equal(toOzt(0.25, "ozt"), 0.25);
  near(toOzt(1000, "g"), 32.150746568627980);
});

test("fine weight: gross weight × fineness × quantity", () => {
  // A Sovereign: 7.98805 g of 22 carat (0.9167) gold holds 0.2354 ozt of pure gold.
  const sov = lot({ grossWeight: 7.98805, weightUnit: "g", fineness: 0.9167 });
  near(fineOzt(sov, 1), (7.98805 * 0.9167) / 31.1034768);
  near(fineOzt(sov, 10), (10 * 7.98805 * 0.9167) / 31.1034768);
  near(fineOzt(lot({ grossWeight: 100, weightUnit: "g", fineness: 0.999 }), 3), 3 * 100 * 0.999 / 31.1034768);
  near(fineOzt(lot({ product: "Silver Britannia 1oz", metal: "silver", fineness: 0.999 }), 25), 24.975);
});

test("melt value and premium, with no premium when the spot price on the day isn't known", () => {
  assert.equal(meltValue(1, 200000), 200000);
  assert.equal(meltValue(0.2354, 200050), 47092); // rounded to the penny once, at the end
  near(premium(110000, 100000)!, 0.1);
  assert.equal(premium(110000, 0), null);
  assert.equal(premium(110000, null), null);
  assert.equal(premiumPaid(lot()), null);
  near(premiumPaid(lot({ fineness: 1, spotAtPurchase: 150000 }))!, (160000 - 150000) / 150000);
});

test("the cost of part of a lot: pieces always add up to what was paid", () => {
  const l = lot({ quantity: 3, pricePaidTotal: 10000 });
  assert.deepEqual([costOfItems(l, 0, 1), costOfItems(l, 1, 2), costOfItems(l, 2, 3)], [3333, 3334, 3333]);
  assert.equal(costOfItems(l, 0, 3), 10000);
  const odd = lot({ quantity: 7, pricePaidTotal: 99999 });
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += costOfItems(odd, i, i + 1);
  assert.equal(sum, 99999);
});

test("what's held: lots never change; sales are taken off on their dates", () => {
  const coins = lot({ id: "c", quantity: 25, pricePaidTotal: 65600, metal: "silver", product: "Silver Britannia 1oz", fineness: 0.999, date: "2023-06-26" });
  const bar = lot({ id: "b", form: "bar", product: "100g bar", grossWeight: 100, weightUnit: "g", quantity: 1, pricePaidTotal: 500000, date: "2024-03-01", cgtExempt: false });
  const sales = [sale({ id: "d1", lotId: "c", quantity: 10, date: "2027-01-10", proceedsTotal: 40000 }), sale({ id: "d2", lotId: "c", quantity: 5, date: "2027-02-10", proceedsTotal: 21000 })];
  assert.equal(coins.quantity, 25, "the lot itself is untouched");
  assert.equal(costHeld([coins, bar], sales, "2023-12-31"), 65600);
  assert.equal(costHeld([coins, bar], sales, "2026-12-31"), 565600);
  // 10 of 25 sold: 26240 of the cost has gone with them.
  assert.equal(costHeld([coins, bar], sales, "2027-01-31"), 565600 - 26240);
  const h = holdings([coins, bar], sales);
  assert.deepEqual(h.map((x) => [x.lot.id, x.left, x.cost]), [["c", 10, 26240], ["b", 1, 500000]]);
  near(h[0].ozt, 9.99);
  assert.equal(leftOf(coins, sales), 10);
  const r = realisedFor(coins, sales);
  assert.deepEqual(r.map((x) => [x.disposal.id, x.cost, x.gain, x.cgtExempt]), [["d1", 26240, 13760, true], ["d2", 13120, 7880, true]]);
});

test("a sale draws from the oldest lots first, only ones bought by then, and says what it couldn't find", () => {
  const a = lot({ id: "a", date: "2021-01-01", quantity: 2 });
  const b = lot({ id: "b", date: "2022-01-01", quantity: 3 });
  const c = lot({ id: "c", date: "2028-01-01", quantity: 9 });
  const other = lot({ id: "o", date: "2020-01-01", product: "Gold Sovereign" });
  const sold = [sale({ id: "x", lotId: "a", quantity: 1 })];
  const r = allocate([c, b, a, other], sold, "gold britannia 1OZ", 3, "2027-06-01");
  assert.deepEqual(r.draws.map((d) => [d.lot.id, d.quantity]), [["a", 1], ["b", 2]]);
  assert.equal(r.short, 0);
  const all = allocate([a, b, c], sold, "Gold Britannia 1oz", 10, "2027-06-01");
  assert.deepEqual([all.draws.map((d) => d.quantity), all.short], [[1, 3], 6]);
});

test("Capital Gains Tax: a first guess from the name, coins only", () => {
  const g = (p: string, f: Parameters<typeof cgtGuess>[1] = "coin") => cgtGuess(p, f).exempt;
  assert.equal(g("1oz Gold Britannia Best Value 24ct"), true);
  assert.equal(g("Full Sovereign 2022"), true);
  assert.equal(g("2023 Bull of Clarence - Tudor Beasts 10oz Silver Coin"), true);
  assert.equal(g("Royal Mint Lunar Year of the Dragon"), true);
  assert.equal(g("1oz Krugerrand"), false);
  assert.equal(g("2023 2oz Perth Mint Lunar Year of the Rabbit Silver Coin"), false);
  assert.equal(g("2023 King Charles III 1oz Silver Coins"), false, "not recognised: chargeable until you say otherwise");
  assert.equal(g("Gold Britannia", "bar"), false);
  assert.equal(g("PAMP 100g", "bar"), false);
  assert.match(cgtGuess("Mystery coin", "coin").why, /not recognised/);
});

test("checking a lot: reported, never corrected", () => {
  const today = "2026-12-12";
  assert.deepEqual(checkLot(lot(), today), {});
  const p = checkLot(lot({ fineness: 99.99, quantity: 0, grossWeight: 0, date: "2027-01-01", vatPaid: 200000, year: 23 }), today);
  assert.deepEqual(Object.keys(p).sort(), ["date", "fineness", "grossWeight", "quantity", "vatPaid", "year"]);
  assert.ok(checkLot(lot({ quantity: 1.5 }), today).quantity);
  assert.ok(checkLot(lot({ pricePaidTotal: 1600.5 }), today).pricePaidTotal);
  assert.deepEqual(checkLot(lot({ fineness: 1 }), today), {});
});

test("checking a sale against its lot", () => {
  const l = lot({ quantity: 5 });
  const before = [sale({ id: "d0", quantity: 3 })];
  assert.deepEqual(checkDisposal(sale({ quantity: 2 }), l, before, "2027-12-31"), {});
  assert.match(checkDisposal(sale({ quantity: 3 }), l, before, "2027-12-31").quantity!, /Only 2 left/);
  assert.match(checkDisposal(sale({ date: "2020-01-01" }), l, [], "2027-12-31").date!, /Before the lot was bought/);
  assert.match(checkDisposal(sale(), l, [], "2026-12-12").date!, /future/);
  assert.deepEqual(checkDisposal(sale(), undefined, [], "2027-12-31"), { lotId: "That lot isn't there." });
  // Changing a sale doesn't count against itself.
  assert.deepEqual(checkDisposal(sale({ id: "d0", quantity: 5 }), l, before, "2027-12-31"), {});
});

test("problems are reported, never fixed: a missing lot, a lot sold twice over, two lots with one id", () => {
  const l = lot({ quantity: 1 });
  const p = metalProblems([l, lot({ path: "L/y.md" })], [sale({ quantity: 2 }), sale({ path: "S/z.md", lotId: "gone" })]);
  assert.deepEqual(p.map((x) => x.why.split(" ").slice(0, 4).join(" ")), ["two lots have the", "this sale draws from", "more of this lot", "more of this lot"]);
});

test("a lot note: every field there and back, readable as plain YAML", () => {
  const l = lot({ year: null, orderRef: "INV-1", serial: "AB123", spotAtPurchase: 150012, vatPaid: 1234, cgtGuessed: true, notes: "Gift", invoices: ["2023-06-26 Dealer invoice.pdf"], weightUnit: "g", grossWeight: 7.98805, fineness: 0.9167 });
  const { path: _p, ...rest } = l;
  const fm = lotFm(rest);
  const back = lotFrom("L/x.md", JSON.parse(JSON.stringify(fm)));
  assert.equal(back.why, null);
  assert.deepEqual(back.lot, l);
  const text = yaml(Object.fromEntries(Object.entries(fm).filter(([, v]) => v !== null)));
  assert.match(text, /^type: ledger-metal-lot\nid: lot1\ndate: 2023-06-26\nmetal: gold\nform: coin\nproduct: Gold Britannia 1oz\nquantity: 1\nweight: 7.98805\nweight unit: g\nfineness: 0.9167\npaid: 1600\ncurrency: GBP\nvat: 12.34\nspot at purchase: 1500.12\n/);
  assert.match(text, /cgt exempt: true\ncgt guessed: true\n/);
  assert.match(text, /invoices:\n {2}- "\[\[2023-06-26 Dealer invoice.pdf\]\]"\n/);
  assert.equal(lotName(l), "2023-06-26 Gold Britannia 1oz");
  // A guess confirmed clears the property rather than leaving it.
  assert.equal(lotFm({ ...rest, cgtGuessed: false })["cgt guessed"], null);
});

test("a lot that doesn't add up isn't read at all, and says why", () => {
  const { path: _p, ...rest } = lot();
  const fm = lotFm(rest);
  assert.match(lotFrom("x", { ...fm, fineness: 999.9 }).why!, /fineness/);
  assert.match(lotFrom("x", { ...fm, quantity: "two" }).why!, /quantity/);
  assert.match(lotFrom("x", { ...fm, id: "" }).why!, /id/);
  assert.equal(lotFrom("x", { ...fm, metal: "tin" }).lot, null);
  // Written by hand: numbers as text are fine, a blank VAT is none.
  assert.equal(lotFrom("x", { ...fm, quantity: "2", vat: "", paid: "1,600.00" }).lot?.pricePaidTotal, 160000);
});

test("a sale note there and back, linking to its lot's note", () => {
  const d = sale({ fees: 250, buyer: "B Buyer", notes: "Part of a larger sale" });
  const { path: _p, ...rest } = d;
  const fm = disposalFm(rest, "2023-06-26 Gold Britannia 1oz");
  assert.equal(fm.lot, "[[2023-06-26 Gold Britannia 1oz]]");
  assert.deepEqual(disposalFrom("S/x.md", JSON.parse(JSON.stringify(fm))).disposal, d);
  assert.match(disposalFrom("x", { ...fm, quantity: 0 }).why!, /how many/);
  assert.match(disposalFrom("x", { ...fm, "lot id": "" }).why!, /lot/);
});

test("a Metals account: valued from its lots, not from entries, and kept out of the chart's start", () => {
  const a = accountFrom("A/Metals.md", "Metals", { type: "ledger-account", group: "Investment", owner: "me", balance: "metals", spendable: false });
  assert.equal(a.metals, true);
  assert.equal(a.typed, true);
  const fm = accountFm(a);
  assert.equal(fm.balance, "metals");
  assert.equal("values" in fm || "opening balance" in fm, false);
  assert.equal(accountFrom("x", "Metals", JSON.parse(JSON.stringify(fm))).metals, true);
  assert.equal(isSetUp(a), false, "not until its lots are joined to it");
  const lots = [lot({ date: "2020-01-01" })];
  const held = { ...a, held: (on: string) => costHeld(lots, [], on) };
  assert.equal(isSetUp(held), true);
  assert.equal(balance(held, [], "2019-12-31"), 0);
  assert.equal(balance(held, [], "2026-12-12"), 160000);
  assert.equal(canSplit(held), false);
  const main = acc("Main", { opening: 50000, openingDate: "2026-12-01" });
  // The move that paid for a lot isn't counted on top of the lot.
  const pay = { ...main, path: "", name: "Main" };
  assert.equal(balance(held, [{ date: "2026-12-05", amount: 160000, what: "Lot", category: "Transfer", account: pay.name, to: "Metals", for: "", note: "", id: "m", path: "T", line: 1, raw: "" }], "2026-12-12"), 160000);
  const w = worthOverTime([main, held], [], "2026-12-12");
  assert.equal(w[0].month, "2026-12");
  assert.equal(w[w.length - 1].total, 50000 + 160000);
});

import { BUILT_IN, allPresets, matchPresets, readPresets, withPreset, withoutPreset } from "../src/metalPresets";
import { invoiceNamed } from "../src/metalRecords";

test("built-in presets make sense: fine weights come out as each coin's metal content", () => {
  for (const p of BUILT_IN) assert.deepEqual(checkLot({ ...lot(), metal: p.metal, form: p.form, product: p.product, grossWeight: p.weight, weightUnit: p.unit, fineness: p.fineness }, "2026-12-12"), {}, p.product);
  const ozOf = (name: string) => { const p = BUILT_IN.find((x) => x.product === name)!; return fineOzt({ grossWeight: p.weight, weightUnit: p.unit, fineness: p.fineness }, 1); };
  near(ozOf("Gold Sovereign"), 0.2354, 1e-4);
  near(ozOf("Krugerrand 1oz"), 1.0000, 2e-4);
  near(ozOf("Gold Britannia 1oz"), 1.0033, 1e-3);
  // Only UK legal tender coins are exempt.
  assert.deepEqual(BUILT_IN.filter((p) => p.cgtExempt).map((p) => p.form), BUILT_IN.filter((p) => p.cgtExempt).map(() => "coin"));
  assert.equal(BUILT_IN.find((p) => p.product === "Krugerrand 1oz")!.cgtExempt, false);
});

test("your presets: kept in a table, replacing a built-in one of the same name, found by any word", () => {
  let t = withPreset("", { product: "Silver Britannia 1oz", metal: "silver", form: "coin", weight: 31.1, unit: "g", fineness: 0.999, cgtExempt: true, own: true });
  t = withPreset(t, { product: "Tudor Beasts 10oz | silver", metal: "silver", form: "coin", weight: 312.07, unit: "g", fineness: 0.9999, cgtExempt: true, own: true });
  assert.match(t, /\| Product \| Metal \| Form \| Weight \| Unit \| Fineness \| CGT exempt \|/);
  const own = readPresets(t);
  assert.deepEqual(own.map((p) => [p.product, p.weight, p.cgtExempt]), [["Silver Britannia 1oz", 31.1, true], ["Tudor Beasts 10oz / silver", 312.07, true]]);
  const all = allPresets(own);
  assert.equal(all.filter((p) => p.product === "Silver Britannia 1oz").length, 1);
  assert.equal(all.find((p) => p.product === "Silver Britannia 1oz")!.weight, 31.1, "yours wins");
  assert.deepEqual(matchPresets(all, "sov").map((p) => p.product), ["Gold Sovereign", "Gold Half Sovereign"]);
  assert.deepEqual(matchPresets(all, "brit 1oz").map((p) => p.product).slice(0, 2), ["Silver Britannia 1oz", "Gold Britannia 1oz"]);
  assert.deepEqual(matchPresets(all, ""), []);
  assert.deepEqual(readPresets(withoutPreset(t, "silver britannia 1OZ")).map((p) => p.product), ["Tudor Beasts 10oz / silver"]);
  // A row that doesn't make sense is left out.
  assert.equal(readPresets(t + "| Odd | tin | coin | 1 | g | 0.9 | no |\n| Odd2 | gold | coin | 1 | g | 99 | no |\n").length, 2);
});

test("a lot's invoice is named after it, and its payment is kept by id", () => {
  assert.deepEqual(invoiceNamed(lot()), { date: "2023-06-26", what: "Gold Britannia 1oz invoice", amount: 160000 });
  const { path: _p, ...rest } = lot({ payment: "pay1" });
  assert.equal(lotFrom("x", JSON.parse(JSON.stringify(lotFm(rest)))).lot?.payment, "pay1");
});
