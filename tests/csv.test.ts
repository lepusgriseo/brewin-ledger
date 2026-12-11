import { test } from "node:test";
import assert from "node:assert/strict";
import { bankLines, cleanName, compare, guessColumns, parseCsv, readAmount, readDate } from "../src/csv";
import { ACCOUNTS, acc, row } from "./helpers";

test("CSV: quotes, separators, line breaks in quotes", () => {
  assert.deepEqual(parseCsv('a,"b, c","say ""hi"""\r\n1,"two\nlines",3\n\n'), [["a", "b, c", 'say "hi"'], ["1", "two\nlines", "3"]]);
  assert.deepEqual(parseCsv("x;y\n1,5;2"), [["x", "y"], ["1,5", "2"]]);
});
test("dates and amounts as banks write them", () => {
  assert.equal(readDate("05/12/2026"), "2026-12-05");
  assert.equal(readDate("12/05/2026", "mdy"), "2026-12-05");
  assert.equal(readDate("2026-12-05T10:00"), "2026-12-05");
  assert.equal(readDate("5 Dec 2026"), "2026-12-05");
  assert.equal(readDate("05-Dec-26"), "2026-12-05");
  assert.equal(readDate("31/02/2026"), null);
  assert.equal(readAmount("-12.50"), -1250);
  assert.equal(readAmount("£1,234.56"), 123456);
  assert.equal(readAmount("(4.20)"), -420);
  assert.equal(readAmount("9.99 DR"), -999);
  assert.equal(readAmount("Balance"), null);
});
test("columns guessed: one amount column, or paid out and paid in", () => {
  const a = parseCsv("Date,Description,Amount,Balance\n01/12/2026,CARD PAYMENT TO CORNER SHOP 1234,-4.20,100.00\n02/12/2026,SALARY,2000.00,2100.00");
  const c = guessColumns(a);
  assert.deepEqual([c.date, c.text, c.amount, c.out, c.in, c.head], [0, 1, 2, -1, -1, true]);
  assert.deepEqual(bankLines(a, c).map((l) => [l.date, l.amount]), [["2026-12-01", -420], ["2026-12-02", 200000]]);
  const b = parseCsv("Date,Type,Details,Paid out,Paid in,Balance\n03 Dec 2026,DEB,Bakery,3.10,,96.90\n04 Dec 2026,FPI,Refund,,5.00,101.90");
  const d = guessColumns(b);
  assert.deepEqual([d.date, d.text, d.amount, d.out, d.in], [0, 2, -1, 3, 4]);
  assert.deepEqual(bankLines(b, d).map((l) => l.amount), [-310, 500]);
  const n = parseCsv("2026-12-01,Shop,-1.00\n2026-12-02,Cafe,-2.00");
  const e = guessColumns(n);
  assert.deepEqual([e.head, e.date, e.text, e.amount], [false, 0, 1, 2]);
});
test("compared: in both, a day out, missing, different, and only in the Ledger", () => {
  const main = ACCOUNTS[0];
  const all = [...ACCOUNTS, acc("Holiday", { potOf: "Main" })];
  const rows = [
    row("2026-12-01", -420, { what: "Corner shop" }),
    row("2026-12-03", -1000, { what: "Bakery" }), // the bank has it a day later
    row("2026-12-05", -2500, { what: "Petrol" }), // the bank says 26.00
    row("2026-12-06", -700, { what: "Cash" }), // not on the bank's file
    row("2026-12-06", 5000, { what: "To pot", account: "Main", to: "Holiday", category: "Transfer" }), // never seen by the bank
    row("2026-12-07", -100, { what: "Card", account: "Card" }),
  ];
  const bank = [
    { date: "2026-12-01", amount: -420, text: "CORNER SHOP", at: 0 },
    { date: "2026-12-04", amount: -1000, text: "BAKERY", at: 1 },
    { date: "2026-12-05", amount: -2600, text: "PETROL STATION", at: 2 },
    { date: "2026-12-06", amount: -1299, text: "FILM CLUB", at: 3 },
  ];
  const r = compare(bank, main, all, rows);
  assert.deepEqual(r.matched.map((m) => [m.row.what, m.days]), [["Corner shop", 0], ["Bakery", 1]]);
  assert.deepEqual(r.different.map((d) => [d.row.what, d.bank.amount]), [["Petrol", -2600]]);
  assert.deepEqual(r.missing.map((m) => m.text), ["FILM CLUB"]);
  assert.deepEqual(r.onlyLedger.map((x) => x.what), ["Cash"]);
});
test("a bank's description made into a name", () => {
  assert.equal(cleanName("CARD PAYMENT TO TESCO STORES 3297 ON 05-12"), "Tesco Stores");
  assert.equal(cleanName("Corner Café"), "Corner Café");
  assert.equal(cleanName("FASTER PAYMENT, REFUND"), "Refund");
});
