import { test } from "node:test";
import assert from "node:assert/strict";
import { accountIndex } from "../src/ledger";
import { agreedFor, openingFor, readAgreed, statementLines, statementStart } from "../src/reconcile";
import { acc, row } from "./helpers";

test("reconcile: agreed statements, the entries a statement shows, and what's guarded", () => {
  assert.deepEqual(readAgreed(["2026-11-30 1,200.50", "2026-10-31 900", "junk"]), [{ date: "2026-10-31", balance: 90000 }, { date: "2026-11-30", balance: 120050 }]);
  const main = acc("Main", { openingDate: "2026-10-01" });
  const pot = acc("Pot", { potOf: "Main", opening: 0, openingDate: "2026-10-01" });
  const other = acc("Other");
  const list = [main, pot, other];
  const rows = [
    row("2026-11-02", -1000, { account: "Main" }),
    row("2026-11-03", 5000, { account: "Main", to: "Pot", category: "Transfer" }), // inside the bank
    row("2026-11-04", 2000, { account: "Other", to: "Pot", category: "Transfer" }), // into a pot from outside
    row("2026-11-05", -300, { account: "Other" }),
  ];
  const lines = statementLines(main, list, rows, "2026-11-01", "2026-11-30");
  assert.deepEqual(lines.map((l) => l.change), [-1000, 2000]);
  const agreed = new Map([["Main", readAgreed(["2026-10-31 1000"])]]);
  const ix = accountIndex(list);
  const of = (a: { name: string }) => agreed.get(a.name) ?? [];
  assert.equal(statementStart(main, of(main), rows), "2026-11-01");
  assert.equal(openingFor(main, list, of(main), rows, "2026-11-01"), 100000);
  assert.deepEqual(agreedFor({ date: "2026-10-31", account: "Other", to: "Pot" }, ix, of), { account: "Main", date: "2026-10-31" });
  assert.equal(agreedFor({ date: "2026-11-01", account: "Main", to: null }, ix, of), null);
  assert.equal(statementStart(main, [], rows), "2026-10-01");
});
