import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_BANK, byBank, kindRuns } from "../src/ledger";
import { BANK_COLOURS, colourOf, readBankColours, withBankColour } from "../src/bankColours";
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


test("kind runs: split where the kind changes, keeping order", () => {
  const [north] = byBank([
    acc("Card", { bank: "North", group: "Credit card" }),
    acc("Bills", { bank: "North", group: "Current" }),
    acc("Saver", { bank: "North", group: "Savings" }),
    acc("Everyday", { bank: "North", group: "Current" }),
  ]);
  assert.deepEqual(kindRuns(north.accounts).map((r) => [r.kind, r.accounts.map((a) => a.name)]), [
    ["Current", ["Bills", "Everyday"]],
    ["Savings", ["Saver"]],
    ["Credit card", ["Card"]],
  ]);
  assert.deepEqual(kindRuns([]), []);
});

test("bank colours: set, change, take off, matched ignoring case", () => {
  const page = "---\ntype: ledger-banks\n---\n# Banks\n\nA colour for each bank.\n";
  let t = withBankColour(page, "North Bank", "blue");
  assert.ok(t.startsWith(page.trimEnd()), "what's above the table stays");
  t = withBankColour(t, "harbour", "green");
  let c = readBankColours(t);
  assert.equal(colourOf(c, "north bank"), "blue");
  assert.equal(colourOf(c, "HARBOUR"), "green");
  assert.equal(colourOf(c, ""), null);
  assert.equal(colourOf(c, "Elsewhere"), null);
  t = withBankColour(t, "NORTH BANK", "red");
  c = readBankColours(t);
  assert.equal(colourOf(c, "North Bank"), "red");
  assert.equal(c.size, 2, "changing a colour doesn't add a second row");
  assert.match(t, /\| harbour \| green \|\n\| NORTH BANK \| red \|/, "A to Z, as typed last");
  t = withBankColour(t, "Harbour", null);
  c = readBankColours(t);
  assert.deepEqual([...c.keys()], ["north bank"]);
  assert.equal(withBankColour(withBankColour("", "A", "pink"), "A", null), "| Bank | Colour |\n| --- | --- |\n");
});

test("bank colours: rows by hand that aren't ours are skipped, writing below the table is kept", () => {
  const t = "# Banks\n\n| Bank | Colour |\n| --- | --- |\n| North | Blue |\n| Odd | tartan |\n| | red |\n\nNotes under it.\n";
  const c = readBankColours(t);
  assert.deepEqual([...c], [["north", "blue"]]);
  const u = withBankColour(t, "Harbour", "cyan");
  assert.ok(u.endsWith("\n\nNotes under it.\n"));
  assert.deepEqual([...readBankColours(u)], [["harbour", "cyan"], ["north", "blue"]]);
  assert.equal(BANK_COLOURS.length, 8);
});
