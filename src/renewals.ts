// Contracts and free trials that end: a warning in the Ledger before they renew or start charging, and
// a reminder for Brewin Planner that names nothing, because Planner tasks are kept in git. Pure.

import { Bill } from "./bills";
import { addDays, daysBetween } from "./dates";

/** Days of warning before the end: a trial needs less, a contract time to shop around. */
export const LEAD = { trial: 7, contract: 30 };
/** Days it's still shown after the end, to say whether it's renewed. */
export const AFTER = 7;

export interface Renewal {
  bill: Bill;
  date: string;
  trial: boolean;
  /** Days to go; below zero once it's passed. */
  days: number;
}

export function renewalsDue(bills: Bill[], today: string): Renewal[] {
  const out: Renewal[] = [];
  for (const b of bills) {
    if (!b.renews || (!b.active && b.lastPosted)) continue;
    const trial = !!b.trial;
    const days = daysBetween(today, b.renews);
    if (days <= (trial ? LEAD.trial : LEAD.contract) && days >= -AFTER) out.push({ bill: b, date: b.renews, trial, days });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** A Planner task that says only that something in the Ledger needs a look. */
export function renewalTask(r: { date: string; trial: boolean }, today: string): { title: string; scheduled: string; due: string; body: string } {
  const lead = addDays(r.date, -(r.trial ? LEAD.trial : LEAD.contract));
  return {
    title: r.trial ? "A free trial ends soon: see Brewin Ledger" : "A contract ends soon: see Brewin Ledger",
    scheduled: lead < today ? today : lead,
    due: r.date,
    body: "Which one is in the Ledger. Nothing more is written here, because tasks are kept in git.",
  };
}
