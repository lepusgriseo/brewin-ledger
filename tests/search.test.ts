import { test } from "node:test";
import assert from "node:assert/strict";
import { matcher } from "../src/search";
import { row } from "./helpers";

const rows = [
  row("2026-11-03", -1250, { what: "Corner shop", category: "Food / Groceries", note: "milk" }),
  row("2026-12-01", -6000, { what: "Boots", category: "Personal", account: "Card", receipts: ["a.jpg"] }),
  row("2026-12-02", 250000, { what: "Salary", category: "Pay" }),
];
const find = (q: string, r: "any" | "with" | "without" = "any") => rows.filter(matcher(q, r)).map((x) => x.what);

test("words match name, category, account, note and date, all of them", () => {
  assert.deepEqual(find("shop"), ["Corner shop"]);
  assert.deepEqual(find("groceries milk"), ["Corner shop"]);
  assert.deepEqual(find("card"), ["Boots"]);
  assert.deepEqual(find("2026-12"), ["Boots", "Salary"]);
  assert.deepEqual(find("november"), ["Corner shop"]);
  assert.deepEqual(find("shop december"), []);
});
test("amounts: as typed, with £, and more or less than", () => {
  assert.deepEqual(find("12.50"), ["Corner shop"]);
  assert.deepEqual(find("£2500"), ["Salary"]);
  assert.deepEqual(find(">50"), ["Boots", "Salary"]);
  assert.deepEqual(find("<=12.5"), ["Corner shop"]);
  assert.deepEqual(find("=60"), ["Boots"]);
});
test("with or without a receipt", () => {
  assert.deepEqual(find("", "with"), ["Boots"]);
  assert.deepEqual(find("", "without"), ["Corner shop", "Salary"]);
});
