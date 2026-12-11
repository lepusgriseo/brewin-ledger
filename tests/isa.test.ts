import { test } from "node:test";
import assert from "node:assert/strict";
import { isaPaidIn, overLimits, taxYear } from "../src/isa";
import { accountFm, accountFrom } from "../src/records";
import { acc, row } from "./helpers";

test("tax year runs 6 April to 5 April", () => {
  assert.deepEqual(taxYear("2026-04-05"), { from: "2025-04-06", to: "2026-04-05", label: "2025/26" });
  assert.deepEqual(taxYear("2026-12-11"), { from: "2026-04-06", to: "2027-04-05", label: "2026/27" });
});
test("ISA paid in: moves in from outside, by kind; not between ISAs, not interest, not before April", () => {
  const list = [
    acc("Main"),
    acc("Cash ISA", { group: "ISA", spendable: false }),
    acc("Holiday", { potOf: "Cash ISA", spendable: false }),
    acc("Shares ISA", { group: "ISA", spendable: false, typed: true, opening: null, openingDate: null, values: [{ date: "2026-01-01", amount: 1 }] }),
    acc("LISA", { group: "ISA", spendable: false, isa: "lifetime" }),
  ];
  const T = { category: "Transfer", account: "Main" };
  const rows = [
    row("2026-04-05", 500000, { ...T, to: "Cash ISA" }), // last tax year
    row("2026-05-01", 300000, { ...T, to: "Cash ISA" }),
    row("2026-06-01", 50000, { ...T, to: "Holiday" }), // a pot counts as its ISA
    row("2026-07-01", 100000, { ...T, to: "Shares ISA" }),
    row("2026-08-01", 100000, { category: "Transfer", account: "Cash ISA", to: "Shares ISA" }), // between ISAs
    row("2026-09-01", 400000, { ...T, to: "LISA" }),
    row("2026-10-01", 2000, { account: "Cash ISA", category: "Pay" }), // interest
  ];
  const y = isaPaidIn(list, rows, "2026-12-11");
  assert.deepEqual([y.total, y.byKind], [850000, { cash: 350000, stocks: 100000, lifetime: 400000 }]);
  assert.deepEqual(overLimits(y, { total: 2000000, cash: 1200000, lifetime: 300000 }), ["Lifetime ISAs"]);
  const l = list[4];
  assert.deepEqual(accountFrom(l.path, l.name, accountFm(l)), l);
});
