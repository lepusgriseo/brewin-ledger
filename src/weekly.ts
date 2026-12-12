// The weekly money check: what it covers, and whether it's due. Pure.

import { Account, CREDIT, isSetUp } from "./ledger";
import { addDays, daysBetween, weekday } from "./dates";

/** How long since its last check before an account is asked about again. */
export const STALE_DAYS = 7;
/** Credit at a service only changes when it's topped up or renews, so once a month is enough. */
export const CREDIT_STALE_DAYS = 31;

/** Accounts whose balance is worth checking against the bank (or the service): your own and joint ones, each once with its pots. */
export const toCheck = (accounts: Account[], today: string): Account[] =>
  accounts.filter((a) => !a.closed && !a.potOf && !a.typed && a.owner !== "other" && isSetUp(a) && (!a.checked || daysBetween(a.checked, today) >= (a.group === CREDIT ? CREDIT_STALE_DAYS : STALE_DAYS)));

/** Due on a Sunday, or any day once a week has gone by without it; not again within six days of the last. */
export function weeklyDue(last: string, today: string): boolean {
  if (last && last > addDays(today, -6)) return false;
  return weekday(today) === 0 || !last || daysBetween(last, today) >= 7;
}
