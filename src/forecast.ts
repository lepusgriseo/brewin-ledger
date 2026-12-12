// The months ahead, day by day: everyday money now, plus pay, minus bills, planned one-offs and
// everyday spending. "Everyday spending" is each category's budget less the bills already in it, or
// where there's no budget, what you spent on average over the last three full months. Pure.

import { addDays, addMonths, daysBetween, isMonth, monthEnd, monthOf, monthStart } from "./dates";
import { Bill, Upcoming, upcoming } from "./bills";
import { Account, Accounts, Side, balance, effect, findAccount, incomeNames, isPosted, monthSummary } from "./ledger";
import { Category, Planned, Row, mainOf, same } from "./table";
import { OtherBudget, budgetAt } from "./budgets";
import { creditStates, isCredit, topUpsNeeded } from "./credit";

export interface AheadMonth {
  month: string;
  opening: number;
  income: number;
  bills: number;
  /** Regular transfers out of everyday money: savings, the joint account. */
  moved: number;
  planned: number;
  everyday: number;
  /** The what-if saving. */
  extra: number;
  closing: number;
  lowest: number;
  lowestDate: string;
  plannedItems: Planned[];
}

/** Full months, newest first, that have anything logged by hand: what an average can be made from. */
export function averageMonths(rows: Row[], today: string, n = 3): string[] {
  const now = monthOf(today);
  const first = rows.filter((r) => !isPosted(r)).map((r) => r.date).sort()[0];
  if (!first) return [];
  const out: string[] = [];
  for (let i = 1; i <= n; i++) {
    const m = addMonths(now, -i);
    // A month logged from part-way through would pull the average down.
    if (first <= addDays(monthStart(m), 6)) out.push(m);
  }
  return out;
}

/** Your everyday (non-bill) spending per category, averaged over those months. */
export function averageSpending(months: string[], rows: Row[], ix: Accounts, cats: Category[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!months.length) return out;
  const hand = rows.filter((r) => !isPosted(r));
  for (const m of months) for (const l of monthSummary(m, "mine", hand, ix, cats).lines) out.set(l.name.toLowerCase(), (out.get(l.name.toLowerCase()) ?? 0) + l.spent);
  for (const [k, v] of out) out.set(k, Math.max(0, Math.round(v / months.length)));
  return out;
}

const dayOf = (p: Planned): string => (isMonth(p.when) ? monthEnd(p.when) : p.when);

export interface AheadInput {
  today: string;
  accounts: Account[];
  ix: Accounts;
  rows: Row[];
  bills: Bill[];
  cats: Category[];
  /** Budgets for one month only, and from before a change. */
  other?: OtherBudget[];
  planned: Planned[];
  months?: number;
  /** Pence a month moved out of everyday money on top of everything else. */
  extraSaving?: number;
}

export interface Ahead {
  months: AheadMonth[];
  /** Whether everyday spending comes from budgets, averages, both, or nothing yet. */
  basis: "budget" | "average" | "both" | "none";
}

export function lookAhead(i: AheadInput): Ahead {
  const n = i.months ?? 12;
  const now = monthOf(i.today);
  const last = monthEnd(addMonths(now, n - 1));
  const spendable = (name: string | null): boolean => {
    const a = findAccount(i.ix, name);
    return !!a && a.owner === "me" && a.spendable && !a.closed;
  };
  const start = i.accounts.filter((a) => a.owner === "me" && a.spendable && !a.closed).reduce((s, a) => s + (balance(a, i.rows, i.today) ?? 0), 0);

  const coming = upcoming(i.bills, i.today, last);
  const averages = averageSpending(averageMonths(i.rows, i.today), i.rows, i.ix, i.cats);
  const income = incomeNames(i.cats);
  const spendCats = i.cats.filter((c) => c.kind === "spending");
  const known = new Set(spendCats.map((c) => c.name.toLowerCase()));
  let usedBudget = false;
  let usedAverage = false;

  // What an everyday category will take in a month, before this month's spending so far.
  const everydayFor = (month: string): number => {
    const isNow = month === now;
    const so = isNow ? monthSummary(month, "mine", i.rows, i.ix, i.cats) : null;
    const spentIn = (name: string) => so?.lines.find((l) => same(l.name, name))?.spent ?? 0;
    const handIn = (name: string) =>
      isNow ? i.rows.filter((r) => monthOf(r.date) === month && !isPosted(r)).reduce((s, r) => {
        const e = effect(r, "mine", i.ix, income);
        return s + (e.kind === "spending" && same(e.category, name) ? e.amount : 0);
      }, 0) : 0;
    const billsIn = (name: string) => coming.filter((u) => monthOf(u.date) === month && billCategory(u, i.ix) !== null && same(billCategory(u, i.ix)!, name)).reduce((s, u) => s + u.amount, 0);
    let sum = 0;
    for (const c of budgetAt(month, spendCats, (i.other ?? []).filter((o) => spendCats.some((s) => same(s.name, o.category))))) {
      if (c.mine !== null) {
        usedBudget = true;
        sum += Math.max(0, c.mine - billsIn(c.name) - spentIn(c.name));
      } else if (averages.has(c.name.toLowerCase())) {
        usedAverage = true;
        sum += Math.max(0, averages.get(c.name.toLowerCase())! - handIn(c.name));
      }
    }
    for (const [name, v] of averages) {
      if (known.has(name)) continue;
      usedAverage = true;
      sum += Math.max(0, v - handIn(name));
    }
    return sum;
  };

  const topUps = topUpsNeeded(creditStates(i.accounts.filter((a) => a.owner === "me"), i.rows, i.bills, i.today, last));
  const months: AheadMonth[] = [];
  let bal = start;
  for (let k = 0; k < n; k++) {
    const month = addMonths(now, k);
    const from = k ? monthStart(month) : i.today;
    const to = monthEnd(month);
    const m: AheadMonth = { month, opening: bal, income: 0, bills: 0, moved: 0, planned: 0, everyday: everydayFor(month), extra: i.extraSaving ?? 0, closing: 0, lowest: bal, lowestDate: from, plannedItems: [] };
    const byDay = new Map<string, number>();
    const on = (date: string, amount: number) => {
      const d = date < from ? from : date;
      byDay.set(d, (byDay.get(d) ?? 0) + amount);
    };
    for (const u of coming) {
      if (monthOf(u.date) !== month && !(k === 0 && u.date < from)) continue;
      const b = u.bill;
      // Topping up credit at a service pays for what it will renew, so it counts with the bills.
      if (b.kind === "transfer" && isCredit(findAccount(i.ix, b.to)) && spendable(b.account) && !spendable(b.to)) {
        m.bills += u.amount;
        on(u.date, -u.amount);
      } else if (b.kind === "transfer") {
        const net = (spendable(b.to) ? u.amount : 0) - (spendable(b.account) ? u.amount : 0);
        m.moved -= net;
        on(u.date, net);
      } else if (spendable(b.account)) {
        if (b.kind === "income") m.income += u.amount;
        else m.bills += u.amount;
        on(u.date, b.kind === "income" ? u.amount : -u.amount);
      }
    }
    // A renewal that's more than the credit at a service holds is topped up from everyday money.
    for (const [date, amount] of topUps) {
      if (monthOf(date) !== month && !(k === 0 && date < from)) continue;
      m.bills += amount;
      on(date, -amount);
    }
    for (const p of i.planned) {
      const d = dayOf(p);
      // A planned cost whose month has gone by is asked about, not carried for ever.
      if (p.done || monthOf(d) !== month) continue;
      m.planned += p.amount;
      m.plannedItems.push(p);
      on(d, -p.amount);
    }
    if (m.extra) on(to, -m.extra);
    const days = daysBetween(from, to) + 1;
    let run = bal;
    let eaten = 0;
    for (let d = 0; d < days; d++) {
      const date = addDays(from, d);
      const share = Math.round((m.everyday * (d + 1)) / days) - eaten;
      eaten += share;
      run += (byDay.get(date) ?? 0) - share;
      if (run < m.lowest || d === 0) {
        m.lowest = run;
        m.lowestDate = date;
      }
    }
    m.closing = run;
    bal = run;
    months.push(m);
  }
  return { months, basis: usedBudget && usedAverage ? "both" : usedBudget ? "budget" : usedAverage ? "average" : "none" };
}

/** The category a coming bill will land in for your figures, or null when it isn't your spending. */
function billCategory(u: Upcoming, ix: Accounts): string | null {
  const b = u.bill;
  if (b.kind === "income" || b.forJoint) return null;
  if (findAccount(ix, b.account)?.owner !== "me") return null;
  if (b.kind === "transfer") return findAccount(ix, b.to)?.owner === "joint" ? "Joint" : null;
  return mainOf(b.category);
}

/** Bills still to come this month that count as spending on one side: what "left to spend" must keep back. */
export function billsToCome(bills: Bill[], ix: Accounts, today: string, side: Side = "mine"): number {
  const counts = (u: Upcoming): boolean => {
    if (side === "mine") return billCategory(u, ix) !== null;
    return u.bill.kind === "bill" && (u.bill.forJoint || findAccount(ix, u.bill.account)?.owner === "joint");
  };
  return upcoming(bills, today, monthEnd(monthOf(today))).filter(counts).reduce((s, u) => s + u.amount, 0);
}
