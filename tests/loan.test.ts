import { test } from "node:test";
import assert from "node:assert/strict";
import { loanState, overpay, payoff } from "../src/loan";
import { accountFm, accountFrom } from "../src/records";
import { acc, bill } from "./helpers";

test("payoff: months, interest, and the first payment split", () => {
  // £10,000 at 6%: £50 interest in the first month; £300 a month clears it in 37 months.
  const p = payoff(1000000, 6, 30000);
  assert.deepEqual(p.first, { interest: 5000, capital: 25000 });
  assert.equal(p.months, 37);
  assert.ok(p.interest > 90000 && p.interest < 100000, String(p.interest));
  assert.equal(payoff(1000000, 6, 5000).months, null);
});
test("loan state from the account, paid by a regular transfer; what overpaying saves", () => {
  const car = acc("Car loan", { group: "Loan", spendable: false, opening: -1000000, openingDate: "2026-12-01", rate: 6 });
  const s = loanState(car, [], [bill("Car", { kind: "transfer", amount: 30000, account: "Main", to: "Car loan" })], "2026-12-11")!;
  assert.deepEqual([s.owed, s.payment, s.fromBills, s.ends], [1000000, 30000, true, "2030-01"]);
  const o = overpay(s, 10000)!;
  assert.equal(o.monthsSooner, 37 - payoff(1000000, 6, 40000).months!);
  assert.ok(o.saved > 0);
  const typed = { ...car, payment: 25000 };
  assert.deepEqual(accountFrom(typed.path, typed.name, accountFm(typed)), typed);
});
