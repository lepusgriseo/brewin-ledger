import { test } from "node:test";
import assert from "node:assert/strict";
import { CREDIT, creditRunningOut, creditState, creditStates, isCredit, topUpFrom, topUpsNeeded } from "../src/credit";
import { lookAhead } from "../src/forecast";
import { perLicence } from "../src/protection";
import { savingsAhead } from "../src/interest";
import { toCheck } from "../src/weekly";
import { accountIndex, canSplit, monthSummary } from "../src/ledger";
import { ACCOUNTS, CATS, acc, bill, row } from "./helpers";

const vpn = (o = {}) => acc("VPN", { group: CREDIT, bank: "Tunnel Co", spendable: false, opening: 2000, openingDate: "2026-11-01", ...o });
const renewal = (o = {}) => bill("VPN renewal", { account: "VPN", amount: 1500, starts: "2026-12-20", lastPosted: "2026-11-20", ...o });

test("the credit covers renewals until it runs out, then each shortfall is topped up to exactly enough", () => {
  const s = creditState(vpn(), [], [renewal()], "2026-12-11", "2027-03-31");
  assert.deepEqual(s.uses.map((u) => [u.date, u.covered, u.short, u.after]), [
    ["2026-12-20", 1500, 0, 500],
    ["2027-01-20", 500, 1000, 0],
    ["2027-02-20", 0, 1500, 0],
    ["2027-03-20", 0, 1500, 0],
  ]);
  assert.equal(s.now, 2000);
  assert.equal(s.next?.date, "2026-12-20");
  assert.equal(s.firstShort?.date, "2027-01-20");
  assert.equal(s.covers, 1);
  assert.deepEqual([...topUpsNeeded([s])], [["2027-01-20", 1000], ["2027-02-20", 1500], ["2027-03-20", 1500]]);
});

test("top-ups count: a regular one, and one logged by hand", () => {
  const regular = bill("Top up VPN", { kind: "transfer", account: "Main", to: "VPN", amount: 1000, starts: "2027-01-10", lastPosted: null, every: { n: 1, unit: "year" } });
  const s = creditState(vpn(), [], [renewal(), regular], "2026-12-11", "2027-01-31");
  assert.deepEqual(s.uses.map((u) => [u.date, u.change, u.short, u.after]), [["2026-12-20", -1500, 0, 500], ["2027-01-10", 1000, 0, 1500], ["2027-01-20", -1500, 0, 0]]);
  assert.equal(s.firstShort, null);
  // Moving money in by hand raises today's credit.
  const byHand = creditState(vpn(), [row("2026-12-05", 1000, { account: "Main", to: "VPN", category: "Transfer" })], [renewal()], "2026-12-11", "2027-01-31");
  assert.equal(byHand.now, 3000);
  assert.equal(byHand.firstShort, null);
});

test("a renewal already due and not posted counts first", () => {
  const s = creditState(vpn({ opening: 1000 }), [], [renewal({ starts: "2026-12-05", lastPosted: "2026-11-05" })], "2026-12-11", "2026-12-31");
  assert.deepEqual(s.uses.map((u) => [u.date, u.short]), [["2026-12-05", 500]]);
  assert.equal(creditRunningOut([s], "2026-12-11").length, 1);
});

test("warned about within 31 days of a renewal it won't cover; never for no renewals or other people's", () => {
  const accounts = [acc("Main"), vpn(), acc("Theirs", { group: CREDIT, owner: "other", opening: 0, spendable: false })];
  const bills = [renewal(), bill("Their renewal", { account: "Theirs", amount: 900, starts: "2026-12-15" })];
  const states = creditStates(accounts, [], bills, "2026-12-11");
  assert.deepEqual(states.map((s) => s.account.name), ["VPN"]);
  assert.equal(creditRunningOut(states, "2026-12-11").length, 0, "the short one is on 20 Jan, more than 31 days off");
  assert.equal(creditRunningOut(creditStates(accounts, [], bills, "2026-12-25"), "2026-12-25").length, 1);
  const none = creditStates([vpn()], [], [], "2026-12-11")[0];
  assert.equal(none.next, null);
  assert.equal(creditRunningOut([none], "2026-12-11").length, 0);
});

test("a top-up comes from where the last one did, else the everyday account with the most", () => {
  const accounts = [acc("Main", { opening: 5000 }), acc("Spare", { opening: 90000 }), acc("Card", { group: "Credit card", opening: 0 }), vpn()];
  assert.equal(topUpFrom(accounts[3], accounts, [], "2026-12-11")?.name, "Spare");
  const rows = [row("2026-11-02", 1000, { account: "Main", to: "VPN" }), row("2026-12-02", 1000, { account: "Card", to: "VPN" })];
  assert.equal(topUpFrom(accounts[3], accounts, rows, "2026-12-11")?.name, "Card");
});

test("credit at a service isn't a deposit, savings, a parent for pots, or checked every week", () => {
  const v = vpn({ checked: "2026-12-01" });
  const accounts = [acc("Main", { bank: "Big Bank" }), v, acc("Pat", { group: "Person", spendable: false, opening: 3000 })];
  assert.equal(isCredit(v), true);
  assert.deepEqual(perLicence(accounts, [], "2026-12-11").map((t) => t.licence), ["Big Bank"]);
  assert.deepEqual(savingsAhead(accounts, [], [], "2026-12-11").map((s) => s.account.name), []);
  assert.equal(canSplit(v), false);
  assert.deepEqual(toCheck(accounts, "2026-12-11").map((a) => a.name), ["Main", "Pat"]);
  assert.deepEqual(toCheck(accounts, "2027-01-01").map((a) => a.name), ["Main", "VPN", "Pat"]);
});

test("a renewal from the credit is spending in its month, wherever the money sat", () => {
  const accounts = [...ACCOUNTS, vpn()];
  const s = monthSummary("2026-12", "mine", [row("2026-12-20", -1500, { account: "VPN", category: "Subscriptions" }), row("2026-12-01", 1000, { account: "Main", to: "VPN", category: "Transfer" })], accountIndex(accounts), CATS);
  assert.equal(s.spent, 1500);
});

test("the months ahead: top-ups count as bills, and what the credit can't cover comes out of everyday money", () => {
  const accounts = [...ACCOUNTS, vpn({ opening: 1000, openingDate: "2026-12-01" })];
  const base = { today: "2026-12-10", accounts, ix: accountIndex(accounts), rows: [], cats: CATS, planned: [] };
  const plain = lookAhead({ ...base, bills: [] });
  const r = renewal({ starts: "2026-12-20", lastPosted: null });
  const a = lookAhead({ ...base, bills: [r] });
  // December: 10 of the 15 is credit, 5 is topped up. January: all 15.
  assert.deepEqual(a.months.slice(0, 2).map((m) => [m.bills, m.moved]), [[500, 0], [1500, 0]]);
  // The renewal is Subscriptions spending, so it takes its share of that budget off everyday spending.
  assert.equal(a.months[1].everyday, plain.months[1].everyday - 1500);
  const topUp = bill("Top up", { kind: "transfer", account: "Main", to: "VPN", amount: 1000, starts: "2027-01-05", every: { n: 1, unit: "year" } });
  const b = lookAhead({ ...base, bills: [r, topUp] });
  assert.deepEqual(b.months.slice(0, 2).map((m) => [m.bills, m.moved]), [[500, 0], [1500, 0]], "1000 moved in, 500 still short");
  for (const m of b.months) assert.equal(m.closing, m.opening + m.income - m.bills - m.moved - m.planned - m.everyday - m.extra);
});
