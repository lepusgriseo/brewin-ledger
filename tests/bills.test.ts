import { test } from "node:test";
import assert from "node:assert/strict";
import { due, everyLabel, everyText, nextDate, occurrences, parseEvery, posting, postingId, priceChange, upcoming, yearly } from "../src/bills";
import { addEntry, dedupe, newMonthText, readMonth } from "../src/table";
import { bill, row } from "./helpers";

test("how often: words in, words out", () => {
  for (const [v, want] of [["month", "month"], ["Monthly", "month"], ["3 months", "3 months"], ["quarterly", "3 months"], ["2 weeks", "2 weeks"], ["1 year", "year"]]) assert.equal(everyText(parseEvery(v)!), want);
  for (const v of ["", "sometimes", "0 months", null]) assert.equal(parseEvery(v), null);
  assert.equal(everyLabel({ n: 3, unit: "month" }), "Quarterly");
});

test("the 31st falls on the last day of shorter months, then goes back", () => {
  assert.deepEqual(occurrences(bill("R", { starts: "2026-12-31" }), "2026-12-01", "2027-05-31"), ["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
  assert.deepEqual(occurrences(bill("L", { starts: "2028-02-29", every: { n: 1, unit: "year" } }), "2028-01-01", "2032-12-31"), ["2028-02-29", "2029-02-28", "2030-02-28", "2031-02-28", "2032-02-29"]);
});

test("weeks, quarters, an end date, and nothing before the start", () => {
  assert.deepEqual(occurrences(bill("W", { starts: "2026-12-04", every: { n: 2, unit: "week" } }), "2026-12-01", "2027-01-05"), ["2026-12-04", "2026-12-18", "2027-01-01"]);
  assert.deepEqual(occurrences(bill("Q", { starts: "2026-11-10", every: { n: 3, unit: "month" }, ends: "2027-05-09" }), "2026-01-01", "2028-01-01"), ["2026-11-10", "2027-02-10"]);
  assert.deepEqual(occurrences(bill("Far", { starts: "2020-01-31" }), "2026-12-01", "2026-12-31"), ["2026-12-31"]);
});

test("weekends: pay comes early, a direct debit late, and neither is posted twice", () => {
  // 26 December 2026 is a Saturday.
  const pay = bill("Pay", { starts: "2026-11-26", weekend: "before", lastPosted: "2026-11-26" });
  assert.deepEqual(due(pay, "2026-12-25"), ["2026-12-25"]);
  assert.deepEqual(due({ ...pay, lastPosted: "2026-12-25" }, "2026-12-31"), []);
  assert.deepEqual(occurrences({ ...pay, weekend: "after" }, "2026-12-01", "2026-12-31"), ["2026-12-28"]);
  // 1 August 2027 is a Sunday: brought back into July.
  assert.deepEqual(occurrences(bill("X", { starts: "2026-01-01", weekend: "before" }), "2027-07-30", "2027-07-31"), ["2027-07-30"]);
});

test("due: everything missed while the app was closed, once", () => {
  const b = bill("B", { lastPosted: "2026-10-15" });
  assert.deepEqual(due(b, "2026-12-15"), ["2026-11-15", "2026-12-15"]);
  assert.deepEqual(due({ ...b, lastPosted: "2026-12-15" }, "2026-12-20"), []);
  assert.deepEqual(due({ ...b, active: false }, "2026-12-20"), []);
  assert.equal(nextDate({ ...b, lastPosted: "2026-12-15" }, "2026-12-15"), "2027-01-15");
});

test("two devices posting the same bill make one entry, and a deleted one stays deleted", () => {
  const b = bill("Music", { lastPosted: "2026-11-15" });
  const post = (t: string) => due(b, "2026-12-16").reduce((x, d) => addEntry(x, posting(b, d)), t);
  const both = post(post(newMonthText("2026-12", "")));
  assert.equal(dedupe(readMonth("p", both).rows).rows.length, 1);
  // Deleting the line leaves `last posted` where it was, so it isn't due again.
  assert.deepEqual(due({ ...b, lastPosted: "2026-12-15" }, "2026-12-16"), []);
});

test("what gets posted: sign, side, transfer, a reminder to check", () => {
  assert.deepEqual([posting(bill("A"), "2026-12-15").amount, posting(bill("A"), "2026-12-15").id], [-1000, "bill-a-2026-12-15"]);
  const t = posting(bill("Save", { kind: "transfer", to: "Saver" }), "2026-12-15");
  assert.deepEqual([t.amount, t.to, t.category], [1000, "Saver", "Transfer"]);
  const v = posting(bill("Gas", { varies: true, forJoint: true }), "2026-12-15");
  assert.deepEqual([v.for, v.note], ["joint", "check amount"]);
});

test("still to come, in order; yearly cost", () => {
  const list = [bill("B", { lastPosted: "2026-11-15" }), bill("A", { starts: "2026-12-12", amount: 12000, every: { n: 1, unit: "year" } })];
  assert.deepEqual(upcoming(list, "2026-12-10", "2026-12-31").map((u) => [u.bill.name, u.date]), [["A", "2026-12-12"], ["B", "2026-12-15"]]);
  assert.deepEqual(list.map(yearly), [12000, 12000]);
});

test("price changes, from what was posted", () => {
  const b = bill("TV", { amount: 1299 });
  const at = (d: string, p: number) => row(d, -p, { id: postingId(b, d) });
  const rows = [at("2026-10-15", 1099), at("2026-11-15", 1299), at("2026-12-15", 1299), row("2026-12-01", -5, { id: "bill-tv-plus-2026-12-01" })];
  assert.deepEqual(priceChange(b, rows), { from: 1099, to: 1299, date: "2026-11-15" });
  assert.deepEqual(priceChange({ ...b, amount: 1499 }, rows), { from: 1299, to: 1499, date: null });
  assert.equal(priceChange({ ...b, varies: true }, rows), null);
  assert.equal(priceChange(b, []), null);
});
