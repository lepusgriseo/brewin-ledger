import { test } from "node:test";
import assert from "node:assert/strict";
import { matchPay, netOf, payTotals } from "../src/payslip";
import { payslipFm, payslipFrom } from "../src/records";
import { row } from "./helpers";

const slip = (date: string, gross: number, net: number) => ({ path: `P/${date}.md`, date, employer: "Acme", gross, tax: 40000, ni: 15000, pension: 10000, studentLoan: 0, other: 0, net, entry: null });

test("payslips: net worked out, tax-year totals, the pay matched, round trip", () => {
  assert.equal(netOf({ gross: 300000, tax: 40000, ni: 15000, pension: 10000, studentLoan: 0, other: 0 }), 235000);
  const slips = [slip("2026-04-05", 300000, 235000), slip("2026-04-25", 300000, 235000), slip("2026-05-25", 300000, 235000)];
  const t = payTotals(slips, "2026-12-11");
  assert.deepEqual([t.label, t.slips.length, t.gross, t.tax, t.net], ["2026/27", 2, 600000, 80000, 470000]);
  const rows = [row("2026-05-22", 235000, { category: "Pay", id: "far" }), row("2026-05-26", 235000, { category: "Pay", id: "near" }), row("2026-05-25", -235000)];
  assert.equal(matchPay(slips[2], rows)?.id, "near");
  assert.equal(matchPay({ ...slips[2], entry: "far" }, rows)?.id, "far");
  assert.equal(matchPay({ ...slips[2], date: "2026-06-25" }, rows), null);
  const { path: _p, ...rest } = slips[1];
  const back = payslipFrom("x.md", payslipFm(rest)).slip!;
  assert.deepEqual({ ...back, path: "" }, { ...rest, path: "" });
  assert.equal(payslipFm(rest).pension, 100);
  assert.equal(payslipFm({ ...rest, pension: 0 })["pension"], null);
  assert.equal(payslipFrom("x.md", { date: "2026-01-01" }).slip, null);
});
