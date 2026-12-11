import { test } from "node:test";
import assert from "node:assert/strict";
import { due, postingId, repeatOf, upcoming } from "../src/bills";
import { matchAccount, placeMove, readSealed, sealedText } from "../src/sealed";
import { Entry } from "../src/table";
import { ACCOUNTS, acc } from "./helpers";

const month = { n: 1, unit: "month" as const };
const e = (o: Partial<Entry> = {}): Entry => ({ date: "2026-12-11", amount: 5000, what: "To Saver", category: "Transfer", account: "Main", to: "Saver", for: "", note: "", id: "abc", ...o });
const full = (o: Partial<Entry>, today = "2026-12-11") => ({ ...repeatOf(e(o), month, today, []), path: "" });

test("an entry made to repeat isn't posted twice, and the next is a month on", () => {
  const b = full({});
  assert.deepEqual([b.kind, b.account, b.to, b.amount, b.category, b.active], ["transfer", "Main", "Saver", 5000, "", true]);
  assert.deepEqual(due(b, "2026-12-11"), []);
  assert.deepEqual(upcoming([b], "2026-12-11", "2027-02-28").map((u) => u.date), ["2027-01-11", "2027-02-11"]);
  assert.equal(postingId(b, "2026-12-11"), "bill-to-saver-2026-12-11");
});

test("dated ahead it waits for its day; dated back it doesn't fill in the past", () => {
  const ahead = full({ date: "2026-12-20" });
  assert.deepEqual([due(ahead, "2026-12-19"), due(ahead, "2026-12-20")], [[], ["2026-12-20"]]);
  assert.deepEqual(due(full({ date: "2026-08-31" }), "2026-12-11"), []);
  assert.deepEqual(due(full({ date: "2026-08-31" }), "2026-12-31"), ["2026-12-31"]);
  assert.deepEqual(due(full({ date: "2026-12-10" }), "2026-12-11"), []);
});

test("spending and income repeat as a bill and as income, under a key of their own", () => {
  assert.deepEqual([full({ amount: -1200, to: null, what: "Gym", category: "Fun", for: "joint" })].map((b) => [b.kind, b.amount, b.category, b.forJoint]), [["bill", 1200, "Fun", true]]);
  assert.equal(full({ amount: 1200, to: null, what: "Pay", category: "Pay" }).kind, "income");
  assert.equal(repeatOf(e({ what: "Gym" }), month, "2026-12-11", ["gym"]).key, "gym-abc");
});

test("an account is matched only when there's one it can be", () => {
  const list = [...ACCOUNTS, acc("Saver two"), acc("Old pot", { closed: true })];
  assert.deepEqual(["main", "SAVER", "two", "sa", "sam", "pot", "ver", "", "nowhere"].map((t) => matchAccount(t, list)), ["Main", "Saver", "Saver two", null, "Sam's pot", "Sam's pot", null, null, null]);
});

test("a locked move survives saving, and version 1.1 leaves it alone", () => {
  const s = { date: "2026-12-11", amount: 5000, what: "", joint: false, note: "", id: "m1", move: { from: "main", to: "saver" } };
  assert.deepEqual(readSealed(sealedText(s)), s);
  assert.equal((JSON.parse(sealedText(s)) as { amount?: number }).amount, undefined);
  const { move: _, ...plain } = s;
  assert.deepEqual(readSealed(sealedText(plain)), plain);
  assert.deepEqual(placeMove(s, ACCOUNTS).entry, e({ id: "m1" }));
  assert.deepEqual(placeMove({ ...s, move: { from: "main", to: "main" } }, ACCOUNTS), { entry: null, from: "Main", to: null });
  assert.deepEqual(placeMove({ ...s, move: { from: "??", to: "saver" } }, ACCOUNTS), { entry: null, from: null, to: "Saver" });
});
