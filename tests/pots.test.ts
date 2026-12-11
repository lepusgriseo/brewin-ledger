import { test } from "node:test";
import assert from "node:assert/strict";
import { accountIndex, balance, inPots, joinPots, netWorth, potsOf, whole } from "../src/ledger";
import { accountFm, accountFrom } from "../src/records";
import { goalProgress } from "../src/goals";
import { matchAccount } from "../src/sealed";
import { acc, row } from "./helpers";

const T = "2026-12-11";
const isa = acc("ISA", { group: "ISA", bank: "North", opening: 500000, rate: 4, spendable: false });
const pot = (name: string, o = {}) => acc(name, { potOf: "isa", opening: 0, openingDate: T, spendable: false, group: "Other", bank: "", ...o });
const list = joinPots([isa, pot("Cigars"), pot("Emergency", { rate: 5 }), acc("Main")]).accounts;
const rows = [row(T, 20000, { account: "ISA", to: "Cigars" }), row(T, 100000, { account: "ISA", to: "Emergency" })];

test("splitting moves money without changing the account's total or net worth", () => {
  assert.deepEqual([balance(list[0], rows, T), inPots(list[0], list, rows, T), whole(list[0], list, rows, T)], [380000, 120000, 500000]);
  assert.equal(netWorth(list, rows, T), netWorth([isa, acc("Main")], [], T));
  assert.equal(whole(list[3], list, rows, T), 100000);
  assert.equal(whole(acc("Empty", { opening: null, openingDate: null }), list, rows, T), null);
});

test("a pot takes its account's bank, group and owner, and its interest unless it has its own", () => {
  assert.deepEqual(potsOf(list[0], list).map((p) => [p.name, p.potOf, p.bank, p.group, p.rate]), [["Cigars", "ISA", "North", "ISA", 4], ["Emergency", "ISA", "North", "ISA", 5]]);
  assert.equal(joinPots([acc("House", { owner: "joint" }), acc("Trip", { potOf: "House" })]).accounts[1].owner, "joint");
});

test("a pot with nowhere to go is an ordinary account, and says so", () => {
  const lost = joinPots([pot("Lost", { potOf: "Gone" })]);
  assert.deepEqual([lost.accounts[0].potOf, lost.why.length], [null, 1]);
  const ring = joinPots([acc("A", { potOf: "B" }), acc("B", { potOf: "A" })]);
  assert.deepEqual([ring.accounts.map((a) => a.potOf), ring.why.length], [[null, null], 2]);
  const self = joinPots([acc("A", { potOf: "A" })]);
  assert.equal(self.accounts[0].potOf, null);
});

test("a pot's note reads back as it was written", () => {
  const fm = accountFm(list[1]);
  assert.equal(fm["pot of"], "[[ISA]]");
  assert.equal(accountFrom("x", "Cigars", fm).potOf, "ISA");
  assert.equal(accountFrom("x", "ISA", accountFm(isa)).potOf, null);
});

test("a goal in an account counts its pots once, and a goal in a pot counts only that", () => {
  const g = (accounts: string[]) => goalProgress({ path: "", name: "g", target: 1000000, by: null, accounts, active: true }, rows, [], accountIndex(list), T).saved;
  assert.deepEqual([g(["ISA"]), g(["ISA", "Cigars"]), g(["Cigars"])], [500000, 500000, 20000]);
});

test("while locked, a pot is found by its name, or with its account's", () => {
  assert.deepEqual(["isa", "cig", "isa emerg", "main"].map((t) => matchAccount(t, list)), ["ISA", "Cigars", "Emergency", "Main"]);
});
