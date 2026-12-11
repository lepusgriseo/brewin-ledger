import { test } from "node:test";
import assert from "node:assert/strict";
import { shortfalls, usualPerDay } from "../src/shortfall";
import { acc, bill, row } from "./helpers";

test("running short before pay day: bills, transfers and usual spending", () => {
  const main = acc("Main", { opening: 50000, openingDate: "2026-10-01" });
  const accounts = [main, acc("Saver", { group: "Savings", spendable: false, opening: 0, openingDate: "2026-10-01" })];
  // £39.20 every week for eight weeks: £5.60 a day. One big buy doesn't change the ordinary week.
  const rows = [0, 1, 2, 3, 4, 5, 6, 7].map((w) => row(`2026-${w < 3 ? "10" : w < 7 ? "11" : "12"}-${["18", "25", "31", "07", "14", "21", "28", "05"][w]}`, -3920, { account: "Main" }));
  rows.push(row("2026-12-10", 2000, { account: "Main", to: "Saver", category: "Transfer" }));
  assert.equal(usualPerDay(main, rows, "2026-12-11"), 560);
  assert.equal(usualPerDay(main, [...rows, row("2026-12-09", -150000, { account: "Main" })], "2026-12-11"), 560);
  const bills = [
    bill("Pay", { kind: "income", amount: 200000, starts: "2026-12-28", lastPosted: "2026-11-28", account: "Main", category: "Pay" }),
    bill("Rent", { amount: 15000, starts: "2026-12-15", lastPosted: "2026-11-15", account: "Main" }),
    bill("To saver", { kind: "transfer", amount: 5000, starts: "2026-12-20", lastPosted: "2026-11-20", account: "Main", to: "Saver" }),
    bill("After pay", { amount: 99999, starts: "2026-12-29", lastPosted: "2026-11-29", account: "Main" }),
  ];
  // Today 500 − 313.60 − 20 = 166.40; less 5.60 a day for 16 days (89.60), rent 150, transfer 50 → −103.20 on the 27th.
  const s = shortfalls(accounts, rows, bills, "2026-12-11");
  assert.deepEqual(s.map((x) => [x.account.name, x.low, x.on, x.payDay]), [["Main", -12320, "2026-12-27", "2026-12-28"]]);
  // Without the transfer and with less spent it stays above zero.
  assert.equal(shortfalls(accounts, [], bills.slice(0, 2), "2026-12-11").length, 0);
});
