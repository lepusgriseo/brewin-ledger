import { test } from "node:test";
import assert from "node:assert/strict";
import { cardDue, cardPayments } from "../src/card";
import { accountFm, accountFrom } from "../src/records";
import { acc, row } from "./helpers";

const CARD = acc("Card", { group: "Credit card", opening: 0, openingDate: "2026-10-01", card: { statementDay: 3, paymentDay: 28, from: "Main" } });

test("card: last statement, due date, paid since, next one building up", () => {
  const rows = [
    row("2026-11-20", -30000, { account: "Card" }),
    row("2026-12-02", -12000, { account: "Card" }),
    row("2026-12-05", -5000, { account: "Card" }), // after the statement: next one
    row("2026-12-08", 10000, { account: "Main", to: "Card", category: "Transfer" }),
  ];
  const d = cardDue(CARD, CARD.card!, rows, "2026-12-11")!;
  assert.deepEqual([d.statement, d.owed, d.due, d.paid, d.left], ["2026-12-03", 42000, "2026-12-28", 10000, 32000]);
  assert.deepEqual(d.next, { statement: "2027-01-03", due: "2027-01-28", soFar: 5000 });
  // Payment day before the statement day: due the month after.
  const early = cardDue(CARD, { statementDay: 20, paymentDay: 5, from: null }, rows, "2026-12-11")!;
  assert.deepEqual([early.statement, early.due, early.owed], ["2026-11-20", "2026-12-05", 30000]);
  assert.deepEqual(cardPayments([CARD], rows, "2026-12-11").map((p) => [p.date, p.amount, p.estimate]), [["2026-12-28", 32000, false], ["2027-01-28", 5000, true]]);
});
test("card days read back; other accounts don't get them", () => {
  assert.deepEqual(accountFrom(CARD.path, CARD.name, accountFm(CARD)), CARD);
  assert.equal("statement day" in accountFm(acc("Main")), false);
});
