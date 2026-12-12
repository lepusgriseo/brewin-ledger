import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_BANK, byBank } from "../src/ledger";
import { acc } from "./helpers";

test("accounts by bank: A to Z ignoring case, no bank last, kinds in order inside", () => {
  const g = byBank([
    acc("Zest saver", { bank: "north bank", group: "Savings" }),
    acc("Gold", { bank: "", typed: true }),
    acc("Card", { bank: "North Bank", group: "Credit card" }),
    acc("Bills", { bank: "North Bank", group: "Current" }),
    acc("Easy ISA", { bank: "Harbour", group: "ISA" }),
    acc("Odd", { bank: "Harbour", group: "Something new" }),
    acc("Everyday", { bank: "North Bank", group: "Current" }),
  ]);
  assert.deepEqual(g.map((x) => [x.bank, x.accounts.map((a) => a.name)]), [
    ["Harbour", ["Easy ISA", "Odd"]],
    ["north bank", ["Bills", "Everyday", "Zest saver", "Card"]],
    [NO_BANK, ["Gold"]],
  ]);
});
