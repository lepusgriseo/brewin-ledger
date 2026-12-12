import { test } from "node:test";
import assert from "node:assert/strict";
import { GOLD_API, ageWords, isCurrent, needsFetch, parseGoldApi, readCache, spotMap, withQuotes, SpotQuote } from "../src/prices";
import { heldValue, holdingGroups, metalTotals } from "../src/metalHoldings";
import type { Lot } from "../src/metals";
import { cleanSettings } from "../src/settingsData";

const answer = (o: Record<string, unknown> = {}) => ({ currency: "GBP", currencySymbol: "£", exchangeRate: 0.7739, name: "Silver", price: 33.932, symbol: "XAG", updatedAt: "2026-12-12T15:32:56Z", ...o });
const q = (o: Partial<SpotQuote> = {}): SpotQuote => ({ metal: "gold", currency: "GBP", pricePerOzt: 288774.5, asOf: "2026-12-12T15:00:00.000Z", stale: false, source: "gold-api.com", fx: null, ...o });

test("gold-api.com: a price in pence, not rounded, with where it came from", () => {
  const s = parseGoldApi(answer(), "silver", "GBP");
  assert.equal(s.pricePerOzt, 3393.2);
  assert.equal(s.asOf, "2026-12-12T15:32:56.000Z");
  assert.deepEqual(s.fx, { from: "USD", rate: 0.7739 });
  assert.equal(parseGoldApi(answer({ currency: "USD", exchangeRate: 1 }), "silver", "USD").fx, null);
});

test("gold-api.com: anything off is refused, not guessed", () => {
  const bad: [Record<string, unknown>, RegExp][] = [
    [{ price: 0 }, /no usable price/],
    [{ price: "33.9" }, /no usable price/],
    [{ currency: "USD" }, /in USD, not GBP/],
    [{ symbol: "XAU" }, /XAU, not silver/],
    [{ updatedAt: "soon" }, /didn't say when/],
  ];
  for (const [o, why] of bad) assert.throws(() => parseGoldApi(answer(o), "silver", "GBP"), why);
  assert.throws(() => parseGoldApi("<html>", "silver", "GBP"), /isn't a price/);
  assert.throws(() => parseGoldApi(null, "silver", "GBP"), /isn't a price/);
});

test("gold-api.com: one request per metal, spaced out, and a failure fails the lot", async () => {
  const asked: string[] = [];
  const waits: number[] = [];
  const get = async (url: string) => {
    asked.push(url);
    return url.includes("XAU") ? answer({ symbol: "XAU", name: "Gold", price: 2887.75 }) : answer();
  };
  const out = await GOLD_API.fetchSpot(["gold", "silver"], "GBP", get, async (ms) => void waits.push(ms));
  assert.deepEqual(asked, ["https://api.gold-api.com/price/XAU/GBP", "https://api.gold-api.com/price/XAG/GBP"]);
  assert.deepEqual(waits, [1100]);
  assert.deepEqual(out.map((x) => [x.metal, x.pricePerOzt]), [["gold", 288775], ["silver", 3393.2]]);
  await assert.rejects(GOLD_API.fetchSpot(["gold"], "GBP", async () => { throw new Error("Couldn't reach api.gold-api.com. No connection?"); }, async () => {}), /No connection/);
});

test("the cache: read back carefully, new prices over old, an old price is never current", () => {
  assert.equal(readCache(null), null);
  assert.equal(readCache({ quotes: [] }), null);
  const c = readCache({ fetchedAt: "2026-12-12T15:00:00Z", quotes: [q(), { metal: "silver", pricePerOzt: -1 }, "junk"], error: { message: "x" } })!;
  assert.equal(c.quotes.length, 1);
  assert.equal(c.error, null);
  const next = withQuotes(c, [q({ metal: "silver", pricePerOzt: 3400 })], "2026-12-12T16:00:00Z");
  assert.deepEqual(next.quotes.map((x) => x.metal), ["gold", "silver"]);
  assert.deepEqual(spotMap(next), { gold: 288774.5, silver: 3400 });
  const now = new Date("2026-12-12T15:10:00Z");
  assert.equal(isCurrent(q(), "2026-12-12T15:00:00Z", now, 15), true);
  assert.equal(isCurrent(q(), "2026-12-12T15:00:00Z", now, 5), false, "fetched too long ago");
  assert.equal(isCurrent(q({ asOf: "2026-12-10T15:00:00Z" }), "2026-12-12T15:00:00Z", now, 15), false, "old at its source");
  assert.equal(isCurrent(q({ stale: true }), "2026-12-12T15:00:00Z", now, 15), false, "the provider said so");
  assert.equal(isCurrent(q(), "", now, 15), false, "never fetched");
});

test("when to ask again: nothing yet, a metal without a price, or older than the setting", () => {
  const now = new Date("2026-12-12T15:10:00Z");
  const c = { fetchedAt: "2026-12-12T15:00:00Z", quotes: [q()], error: null };
  assert.equal(needsFetch(null, ["gold"], now, 15), true);
  assert.equal(needsFetch(null, [], now, 15), false);
  assert.equal(needsFetch(c, ["gold"], now, 15), false);
  assert.equal(needsFetch(c, ["gold", "silver"], now, 15), true);
  assert.equal(needsFetch(c, ["gold"], now, 5), true);
});

test("ages in words", () => {
  const now = new Date("2026-12-12T15:00:00Z");
  assert.equal(ageWords("2026-12-12T14:59:30Z", now), "just now");
  assert.equal(ageWords("2026-12-12T14:59:00Z", now), "1 minute ago");
  assert.equal(ageWords("2026-12-12T12:00:00Z", now), "3 hours ago");
  assert.equal(ageWords("2026-12-09T15:00:00Z", now), "3 days ago");
});

const lot = (o: Partial<Lot> = {}): Lot => ({
  path: "L/x.md", id: "a", date: "2023-06-26", metal: "gold", form: "coin", product: "Gold Britannia 1oz", year: null, quantity: 2, grossWeight: 1, weightUnit: "ozt", fineness: 1,
  pricePaidTotal: 300000, currency: "GBP", vatPaid: 0, spotAtPurchase: null, dealer: "", orderRef: "", serial: "", storage: "", cgtExempt: true, cgtGuessed: false, notes: "", invoices: [], payment: null, ...o,
});
const lots = [lot(), lot({ id: "b", metal: "silver", product: "Silver bar 1kg", form: "bar", quantity: 1, grossWeight: 1000, weightUnit: "g", fineness: 0.999, pricePaidTotal: 90000 })];

test("melt value and gain at spot; a metal without a price has none", () => {
  const spot = { gold: 200000, silver: 3000 };
  const g = holdingGroups(lots, [], "2026-12-12", "product", spot);
  assert.equal(g[0].lines[0].melt, 400000);
  assert.equal(g[0].lines[0].gain, 100000);
  assert.ok(Math.abs(g[0].lines[0].gainPct! - 1 / 3) < 1e-12);
  const silverOzt = (1000 / 31.1034768) * 0.999;
  assert.equal(g[1].melt, Math.round(silverOzt * 3000));
  const t = metalTotals(lots, [], "2026-12-12", spot);
  assert.equal(t.melt, 400000 + Math.round(silverOzt * 3000));
  assert.deepEqual(t.unpriced, []);
  const half = metalTotals(lots, [], "2026-12-12", { gold: 200000 });
  assert.equal(half.melt, null);
  assert.deepEqual(half.unpriced, ["silver"]);
  assert.equal(holdingGroups(lots, [], "2026-12-12", "product", { gold: 200000 })[1].lines[0].gain, null);
});

test("the Metals account: at spot today when every metal has a price, at cost otherwise and on past days", () => {
  const spot = { gold: 200000, silver: 3000 };
  const melt = metalTotals(lots, [], "2026-12-12", spot).melt;
  assert.equal(heldValue(lots, [], "2026-12-12", "2026-12-12", spot), melt);
  assert.equal(heldValue(lots, [], "2026-11-30", "2026-12-12", spot), 390000);
  assert.equal(heldValue(lots, [], "2026-12-12", "2026-12-12", { gold: 200000 }), 390000);
  assert.equal(heldValue(lots, [], "2026-12-12", "2026-12-12", {}), 390000);
});

test("price settings: a provider that isn't known, or an odd time, falls back", () => {
  assert.equal(cleanSettings({}).spotProvider, "gold-api");
  assert.equal(cleanSettings({ spotProvider: "off" }).spotProvider, "off");
  assert.equal(cleanSettings({ spotProvider: "made-up" }).spotProvider, "gold-api");
  assert.equal(cleanSettings({ spotMinutes: 60 }).spotMinutes, 60);
  assert.equal(cleanSettings({ spotMinutes: 7 }).spotMinutes, 15);
});
