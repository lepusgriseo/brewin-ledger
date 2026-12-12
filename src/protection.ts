// Deposit protection: your cash added up per banking licence, against the limit per person (a setting).
// A joint account counts half to you. Brands that share a licence are put together with the account's
// "licence" property; without it, the bank's name is the licence. Investments, pensions, stocks and
// shares ISAs, credit at a service and what's owed aren't deposits, so they aren't in it. Pure.

import { Account, CREDIT, whole } from "./ledger";
import { isDebt } from "./loan";
import { isaKind } from "./isa";
import { Row } from "./table";

export interface BankTotal {
  licence: string;
  /** The banks (brands) in it. */
  banks: string[];
  total: number;
  accounts: Account[];
}
const isDeposit = (a: Account, all: Account[]): boolean =>
  !a.closed && !a.potOf && !a.typed && !isDebt(a.group) && !["Investment", "Pension", "Person", CREDIT].includes(a.group) && a.owner !== "other" && isaKind(a, all) !== "stocks";

export function perLicence(accounts: Account[], rows: Row[], today: string): BankTotal[] {
  const out = new Map<string, BankTotal>();
  for (const a of accounts) {
    if (!isDeposit(a, accounts) || !a.bank.trim()) continue;
    const v = whole(a, accounts, rows, today);
    if (v === null || v <= 0) continue;
    const licence = (a.licence || a.bank).trim();
    const k = licence.toLowerCase();
    const t = out.get(k) ?? { licence, banks: [], total: 0, accounts: [] };
    if (!t.banks.some((b) => b.toLowerCase() === a.bank.trim().toLowerCase())) t.banks.push(a.bank.trim());
    t.total += a.owner === "joint" ? Math.round(v / 2) : v;
    t.accounts.push(a);
    out.set(k, t);
  }
  return [...out.values()].sort((x, y) => y.total - x.total);
}
