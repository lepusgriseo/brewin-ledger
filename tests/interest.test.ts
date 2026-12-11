import { test } from "node:test";
import assert from "node:assert/strict";
import { rateOn, savingsAhead, withRate } from "../src/interest";
import { accountFm, accountFrom } from "../src/records";
import { acc, bill } from "./helpers";

test("past rates kept, and the rate on any day", () => {
  const a = acc("Saver", { group: "Savings", spendable: false, rate: 4, openingDate: "2026-01-01" });
  const rates = withRate(a, 3.5, "2026-12-11");
  assert.deepEqual(rates, [{ date: "2026-01-01", rate: 4 }, { date: "2026-12-11", rate: 3.5 }]);
  const b = { ...a, rate: 3.5, rates };
  assert.equal(rateOn(b, "2026-06-01"), 4);
  assert.equal(rateOn(b, "2026-12-11"), 3.5);
  assert.deepEqual(withRate(b, 3.5, "2026-12-12"), rates);
  assert.deepEqual(accountFrom(b.path, b.name, accountFm(b)), b);
});
test("savings ahead: interest and regular transfers in", () => {
  const saver = acc("Saver", { group: "Savings", spendable: false, rate: 4, opening: 100000 });
  const s = savingsAhead([acc("Main"), saver], [], [bill("To saver", { kind: "transfer", amount: 10000, account: "Main", to: "Saver" })], "2026-12-11");
  assert.equal(s.length, 1);
  assert.equal(s[0].perMonth, 10000);
  assert.equal(s[0].then, 100000 + 120000 + s[0].interest);
  assert.ok(s[0].interest > 4000 && s[0].interest < 7000, String(s[0].interest));
});
