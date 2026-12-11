// Credit cards: the last statement, what it said was owed, when it's due, what's been paid since, and
// the next statement building up. Pure.

import { Account, balance } from "./ledger";
import { addDays, addMonths, dayIn, monthOf } from "./dates";
import { Row, same } from "./table";

export interface CardDays {
  /** Day of the month the statement is made up to. */
  statementDay: number;
  /** Day of the month the payment is due. */
  paymentDay: number;
  /** The account that pays it. */
  from: string | null;
}

export interface CardDue {
  statement: string;
  /** What the statement said was owed. */
  owed: number;
  due: string;
  /** Paid into the card since the statement. */
  paid: number;
  /** Still to pay by the due date. */
  left: number;
  /** The next statement, and what's on it so far. */
  next: { statement: string; due: string; soFar: number };
}

const statementOn = (month: string, day: number): string => dayIn(month, day);
/** The due date after a statement: the payment day in that month if it's later, else the next month. */
const dueAfter = (statement: string, c: CardDays): string => {
  const same = dayIn(monthOf(statement), c.paymentDay);
  return same > statement ? same : dayIn(addMonths(monthOf(statement), 1), c.paymentDay);
};

export function cardDue(a: Account, c: CardDays, rows: Row[], today: string): CardDue | null {
  if (a.opening === null || !a.openingDate) return null;
  let statement = statementOn(monthOf(today), c.statementDay);
  if (statement > today) statement = statementOn(addMonths(monthOf(today), -1), c.statementDay);
  if (statement < a.openingDate) return null;
  const owed = Math.max(0, -(balance(a, rows, statement) ?? 0));
  const after = addDays(statement, 1);
  const paid = rows.filter((r) => r.to && same(r.to, a.name) && r.date >= after && r.date <= today).reduce((s, r) => s + r.amount, 0);
  const left = Math.max(0, owed - paid);
  const nextStatement = statementOn(addMonths(monthOf(statement), 1), c.statementDay);
  const now = Math.max(0, -(balance(a, rows, today) ?? 0));
  return { statement, owed, due: dueAfter(statement, c), paid, left, next: { statement: nextStatement, due: dueAfter(nextStatement, c), soFar: Math.max(0, now - left) } };
}

/** Card payments still to come from each account: this statement's, then the next one's so far. */
export function cardPayments(accounts: (Account & { card?: CardDays | null })[], rows: Row[], today: string): { card: Account; from: string | null; date: string; amount: number; estimate: boolean }[] {
  const out: { card: Account; from: string | null; date: string; amount: number; estimate: boolean }[] = [];
  for (const a of accounts) {
    if (!a.card || a.closed) continue;
    const d = cardDue(a, a.card, rows, today);
    if (!d) continue;
    if (d.left > 0) out.push({ card: a, from: a.card.from, date: d.due < today ? today : d.due, amount: d.left, estimate: false });
    if (d.next.soFar > 0) out.push({ card: a, from: a.card.from, date: d.next.due, amount: d.next.soFar, estimate: true });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date));
}
