// Loans and mortgages: what's left, how each payment splits between interest and what's owed, when it's
// paid off, and what paying more each month saves. Interest is the yearly rate over twelve months, on
// what's owed at the start of each. Pure.

import { Account, balance } from "./ledger";
import { Bill, monthly } from "./bills";
import { addMonths, monthOf } from "./dates";
import { Row, same } from "./table";

export const DEBT_GROUPS = ["Loan", "Mortgage"];
/** What you owe is typed as a plain figure and kept as a minus: cards, loans and mortgages. */
export const isDebt = (group: string): boolean => group === "Credit card" || DEBT_GROUPS.includes(group);
export const isLoan = (group: string): boolean => DEBT_GROUPS.includes(group);

export interface Payoff {
  /** Months to clear it; null when the payment doesn't cover the interest (or within 60 years). */
  months: number | null;
  interest: number;
  /** The first payment: interest, and what comes off what's owed. */
  first: { interest: number; capital: number };
}
export function payoff(owed: number, rate: number, payment: number): Payoff {
  const r = rate / 100 / 12;
  const firstInterest = Math.round(owed * r);
  const first = { interest: Math.min(firstInterest, payment), capital: Math.max(0, Math.min(owed, payment - firstInterest)) };
  if (owed <= 0) return { months: 0, interest: 0, first: { interest: 0, capital: 0 } };
  if (payment <= firstInterest) return { months: null, interest: 0, first };
  let left = owed;
  let interest = 0;
  for (let m = 1; m <= 720; m++) {
    const i = Math.round(left * r);
    interest += i;
    left = left + i - payment;
    if (left <= 0) return { months: m, interest, first };
  }
  return { months: null, interest, first };
}

export interface LoanState {
  owed: number;
  rate: number;
  payment: number;
  /** Where the payment comes from: a regular transfer, or the figure on the account. */
  fromBills: boolean;
  plan: Payoff;
  /** The month the last payment is made. */
  ends: string | null;
}
/** The monthly payment: regular transfers into it, else the one typed on the account. */
export function loanPayment(a: Account, bills: Bill[]): { payment: number; fromBills: boolean } {
  const fromBills = bills.filter((b) => b.active && b.kind === "transfer" && !!b.to && same(b.to, a.name)).reduce((s, b) => s + monthly(b), 0);
  return fromBills ? { payment: fromBills, fromBills: true } : { payment: a.payment ?? 0, fromBills: false };
}
export function loanState(a: Account, rows: Row[], bills: Bill[], today: string): LoanState | null {
  const b = balance(a, rows, today);
  if (b === null) return null;
  const owed = Math.max(0, -b);
  const { payment, fromBills } = loanPayment(a, bills);
  const plan = payoff(owed, a.rate, payment);
  return { owed, rate: a.rate, payment, fromBills, plan, ends: plan.months === null ? null : addMonths(monthOf(today), plan.months) };
}

/** Paying `extra` more each month: how much sooner, and the interest saved. */
export function overpay(s: LoanState, extra: number): { monthsSooner: number; saved: number } | null {
  const more = payoff(s.owed, s.rate, s.payment + extra);
  if (more.months === null) return null;
  if (s.plan.months === null) return { monthsSooner: Infinity, saved: 0 };
  return { monthsSooner: s.plan.months - more.months, saved: s.plan.interest - more.interest };
}
