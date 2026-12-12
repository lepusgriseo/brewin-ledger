// Payslips: what was earned and what came off it, kept beside the pay it matches, with totals for the tax
// year. The payslip's own file is attached to that pay, so it's encrypted and renamed like any receipt. Pure.

import { taxYear } from "./isa";
import { Row, same } from "./table";
import { addDays } from "./dates";

export interface Payslip {
  path: string;
  /** Paid on. */
  date: string;
  employer: string;
  gross: number;
  tax: number;
  ni: number;
  pension: number;
  studentLoan: number;
  /** Anything else taken off. */
  other: number;
  net: number;
  /** The pay it matches, by its ID. */
  entry: string | null;
}
export const DEDUCTIONS: [keyof Payslip & ("tax" | "ni" | "pension" | "studentLoan" | "other"), string][] = [
  ["tax", "Income tax"], ["ni", "National Insurance"], ["pension", "Pension"], ["studentLoan", "Student loan"], ["other", "Other deductions"],
];

/** What should reach the bank: gross less everything taken off. */
export const netOf = (p: Pick<Payslip, "gross" | "tax" | "ni" | "pension" | "studentLoan" | "other">): number => p.gross - p.tax - p.ni - p.pension - p.studentLoan - p.other;

export interface PayTotals {
  label: string;
  from: string;
  to: string;
  slips: Payslip[];
  gross: number;
  tax: number;
  ni: number;
  pension: number;
  studentLoan: number;
  other: number;
  net: number;
}
/** The tax year a date falls in, added up. */
export function payTotals(slips: Payslip[], date: string): PayTotals {
  const t = taxYear(date);
  const inYear = slips.filter((s) => s.date >= t.from && s.date <= t.to).sort((a, b) => b.date.localeCompare(a.date));
  const sum = (k: "gross" | "tax" | "ni" | "pension" | "studentLoan" | "other" | "net") => inYear.reduce((n, s) => n + s[k], 0);
  return { label: t.label, from: t.from, to: t.to, slips: inYear, gross: sum("gross"), tax: sum("tax"), ni: sum("ni"), pension: sum("pension"), studentLoan: sum("studentLoan"), other: sum("other"), net: sum("net") };
}

/** The pay a payslip goes with: income of the net amount, within four days of its date, the nearest first. */
export function matchPay(slip: Pick<Payslip, "date" | "net" | "entry">, rows: Row[]): Row | null {
  if (slip.entry) {
    const r = rows.find((x) => x.id === slip.entry);
    if (r) return r;
  }
  const near = rows.filter((r) => !r.to && r.amount === slip.net && r.amount > 0 && r.date >= addDays(slip.date, -4) && r.date <= addDays(slip.date, 4));
  const gap = (r: Row) => Math.abs(Date.parse(r.date) - Date.parse(slip.date));
  return near.sort((a, b) => gap(a) - gap(b))[0] ?? null;
}

/** The employer named last, for the next payslip. */
export const lastEmployer = (slips: Payslip[]): string => [...slips].sort((a, b) => b.date.localeCompare(a.date))[0]?.employer ?? "";
/** Whether a payslip is already kept for this employer and day. */
export const hasSlip = (slips: Payslip[], employer: string, date: string): boolean => slips.some((s) => s.date === date && same(s.employer, employer));
