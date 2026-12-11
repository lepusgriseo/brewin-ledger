import { test } from "node:test";
import assert from "node:assert/strict";
import { perLicence } from "../src/protection";
import { accountFm, accountFrom } from "../src/records";
import { acc } from "./helpers";

test("per licence: brands sharing one put together, joint half, not investments or what's owed", () => {
  const list = [
    acc("Main", { bank: "Big Bank", opening: 5000000 }),
    acc("Saver", { bank: "Sister Brand", licence: "Big Bank", opening: 8000000, spendable: false }),
    acc("Joint", { bank: "Big Bank", owner: "joint", opening: 2000000 }),
    acc("Card", { bank: "Big Bank", group: "Credit card", opening: -10000 }),
    acc("Fund", { bank: "Big Bank", group: "Investment", typed: true, opening: null, openingDate: null, values: [{ date: "2026-01-01", amount: 9999999 }] }),
    acc("Small", { bank: "Little Mutual", opening: 100000 }),
    acc("Sam", { bank: "Big Bank", owner: "other", opening: 100000 }),
  ];
  const p = perLicence(list, [], "2026-12-11");
  assert.deepEqual(p.map((x) => [x.licence, x.banks, x.total]), [["Big Bank", ["Big Bank", "Sister Brand"], 14000000], ["Little Mutual", ["Little Mutual"], 100000]]);
  const s = list[1];
  assert.deepEqual(accountFrom(s.path, s.name, accountFm(s)), s);
});
