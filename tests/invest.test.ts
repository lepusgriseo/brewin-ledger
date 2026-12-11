import { test } from "node:test";
import assert from "node:assert/strict";
import { fromUnits, growthOf, worthSplit } from "../src/invest";
import { accountFm, accountFrom } from "../src/records";
import { acc, row } from "./helpers";

test("growth: first value plus money moved in, against today's worth", () => {
  const fund = acc("Fund", { group: "Investment", spendable: false, typed: true, opening: null, openingDate: null, values: [{ date: "2026-01-01", amount: 100000 }, { date: "2026-12-01", amount: 130000 }], units: 120.5 });
  const rows = [row("2026-06-01", 20000, { account: "Main", to: "Fund", category: "Transfer" })];
  const g = growthOf(fund, rows, "2026-12-11")!;
  assert.deepEqual([g.paidIn, g.now, g.growth, g.pct], [120000, 130000, 10000, 8.3]);
  assert.deepEqual(growthOf({ ...fund, paidIn: 90000 }, rows, "2026-12-11")!.paidIn, 110000);
  assert.equal(fromUnits(120.5, 10789), 1300075);
  assert.deepEqual(accountFrom(fund.path, fund.name, accountFm(fund)), fund);
});
test("worth split by how soon it can be used", () => {
  const list = [
    acc("Main", { opening: 50000 }),
    acc("Fund", { group: "Investment", typed: true, opening: null, openingDate: null, values: [{ date: "2026-01-01", amount: 100000 }] }),
    acc("Work pension", { group: "Pension", typed: true, opening: null, openingDate: null, values: [{ date: "2026-01-01", amount: 300000 }] }),
    acc("Card", { group: "Credit card", opening: -20000 }),
    acc("Joint", { owner: "joint", opening: 99999 }),
  ];
  assert.deepEqual(worthSplit(list, [], "2026-12-11"), { reach: 50000, invested: 100000, pensions: 300000, owed: -20000, lent: 0 });
});
