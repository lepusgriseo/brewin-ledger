// Account, bill and goal notes: their properties to records and back. Pure.

import type { CardDays } from "./card";
import type { IsaKind } from "./isa";
import { isISO, isMonth } from "./dates";
import { Account, GROUPS, OWNERS, Owner } from "./ledger";
import { Bill, BillKind, everyText, parseEvery, slug } from "./bills";
import { Goal } from "./goals";
import { readAgreed } from "./reconcile";
import { Payslip, netOf } from "./payslip";
import { asNumber, plainMoney, toPence } from "./money";

export type FM = Record<string, unknown>;

/** A property as plain text: `[[Folder/Name|alias]]` becomes Name. */
export function plain(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  const m = /^\[\[([^\]|#]+)[^\]]*\]\]$/.exec(s);
  return m ? m[1].split("/").pop()!.replace(/\.md$/, "").trim() : s;
}
const iso = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.trim().slice(0, 10) : "";
  return isISO(s) ? s : null;
};
const yes = (v: unknown): boolean => v === true || /^(true|yes)$/i.test(typeof v === "string" ? v.trim() : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : v === null || v === undefined || v === "" ? [] : [v]);
const link = (name: string | null): string | null => (name ? `[[${name}]]` : null);

// Accounts

export function accountFrom(path: string, name: string, fm: FM): Account {
  const group = plain(fm.group);
  const owner = plain(fm.owner).toLowerCase() as Owner;
  const values = list(fm.values)
    .map((v) => /^(\d{4}-\d{2}-\d{2})\s+(\S+)$/.exec(String(v).trim()))
    .map((m) => (m && isISO(m[1]) ? { date: m[1], amount: toPence(m[2]) } : null))
    .filter((v): v is { date: string; amount: number } => !!v && v.amount !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
  const g = GROUPS.find((x) => x.toLowerCase() === group.toLowerCase()) ?? (group || "Other");
  return {
    path,
    name,
    bank: plain(fm.bank),
    group: g,
    owner: OWNERS.includes(owner) ? owner : "me",
    opening: toPence(fm["opening balance"]),
    openingDate: iso(fm["opening date"]),
    rate: Number(fm.rate) || 0,
    values,
    // A Metals account is valued, not added up from entries, so it counts as typed wherever that matters.
    typed: plain(fm.balance) ? /^(typed|metals)$/i.test(plain(fm.balance)) : values.length > 0,
    ...(/^metals$/i.test(plain(fm.balance)) ? { metals: true } : {}),
    spendable: fm.spendable === undefined || fm.spendable === null ? g === "Current" || g === "Credit card" : yes(fm.spendable),
    closed: yes(fm.closed),
    checked: iso(fm.checked),
    agreed: readAgreed(fm.agreed),
    potOf: plain(fm["pot of"]) || null,
    card: cardFrom(g, fm),
    payment: ["Loan", "Mortgage"].includes(g) ? toPence(fm.payment) : null,
    units: Number.isFinite(Number(fm.units)) && Number(fm.units) > 0 ? Number(fm.units) : null,
    paidIn: toPence(fm["paid in"]),
    licence: plain(fm.licence) || null,
    isa: g === "ISA" && ["cash", "stocks", "lifetime"].includes(plain(fm.isa).toLowerCase()) ? (plain(fm.isa).toLowerCase() as IsaKind) : null,
    rates: list(fm.rates)
      .map((v) => /^(\d{4}-\d{2}-\d{2})\s+([\d.]+)%?$/.exec(String(v).trim()))
      .filter((m): m is RegExpExecArray => !!m && isISO(m[1]) && Number.isFinite(Number(m[2])))
      .map((m) => ({ date: m[1], rate: Number(m[2]) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
}
function cardFrom(group: string, fm: FM): CardDays | null {
  const s = Number(fm["statement day"]);
  const p = Number(fm["payment day"]);
  if (group !== "Credit card" || !Number.isInteger(s) || !Number.isInteger(p) || s < 1 || s > 31 || p < 1 || p > 31) return null;
  return { statementDay: s, paymentDay: p, from: plain(fm["pays from"]) || null };
}
export function accountFm(a: Omit<Account, "path" | "name">): FM {
  return {
    type: "ledger-account",
    bank: a.bank || null,
    group: a.group,
    owner: a.owner,
    balance: a.metals ? "metals" : a.typed ? "typed" : "entries",
    ...(a.metals ? {} : a.typed ? { values: a.values.map((v) => `${v.date} ${plainMoney(v.amount)}`) } : { "opening balance": a.opening === null ? null : asNumber(a.opening), "opening date": a.openingDate }),
    rate: a.rate || null,
    ...(["Loan", "Mortgage"].includes(a.group) ? { payment: a.payment ? asNumber(a.payment) : null } : {}),
    ...(a.typed ? { units: a.units || null, "paid in": a.paidIn === null || a.paidIn === undefined ? null : asNumber(a.paidIn) } : {}),
    ...(a.group === "ISA" ? { isa: a.isa ?? null } : {}),
    licence: a.licence || null,
    rates: a.rates?.length ? a.rates.map((r) => `${r.date} ${r.rate}`) : null,
    spendable: a.spendable,
    ...(a.closed ? { closed: true } : {}),
    ...(a.checked ? { checked: a.checked } : {}),
    "pot of": link(a.potOf),
    ...(a.group === "Credit card" ? { "statement day": a.card?.statementDay ?? null, "payment day": a.card?.paymentDay ?? null, "pays from": link(a.card?.from ?? null) } : {}),
  };
}

// Bills

export function billFrom(path: string, name: string, fm: FM): { bill: Bill | null; why: string | null } {
  const kind = (plain(fm.kind).toLowerCase() || "bill") as BillKind;
  const amount = toPence(fm.amount);
  const every = parseEvery(fm.every);
  const starts = iso(fm.starts);
  const to = plain(fm.to) || null;
  const active = fm.active === undefined || fm.active === null ? true : yes(fm.active);
  const why = !["bill", "income", "transfer"].includes(kind) ? `kind "${kind}" isn't bill, income or transfer`
    : !every ? "no repeat (every: month, 3 months, year…)"
    : active && amount === null ? "no amount"
    : active && !starts ? "no start date"
    : active && !plain(fm.account) ? "no account"
    : active && kind === "transfer" && !to ? "no account to transfer to" : null;
  if (why || !every) return { bill: null, why };
  return {
    why: null,
    bill: {
      path, name, kind, every, to, active,
      amount: Math.abs(amount ?? 0),
      starts: starts ?? "",
      ends: iso(fm.ends),
      weekend: (["before", "after"].includes(plain(fm.weekend).toLowerCase()) ? plain(fm.weekend).toLowerCase() : "") as Bill["weekend"],
      account: plain(fm.account),
      category: plain(fm.category),
      forJoint: /^joint$/i.test(plain(fm.for)),
      varies: yes(fm.varies),
      lastPosted: iso(fm["last posted"]),
      key: plain(fm.key) || slug(name),
      details: typeof fm.details === "string" && fm.details.trim() ? fm.details.trim() : null,
      setAside: plain(fm["set aside"]) || null,
      renews: iso(fm.renews),
      trial: yes(fm.trial),
    },
  };
}
export function billFm(b: Omit<Bill, "path" | "name">): FM {
  return {
    type: "ledger-bill",
    kind: b.kind,
    amount: asNumber(b.amount),
    every: everyText(b.every),
    starts: b.starts || null,
    ends: b.ends,
    weekend: b.weekend || null,
    account: link(b.account),
    to: b.kind === "transfer" ? link(b.to) : null,
    category: b.kind === "transfer" ? null : b.category || null,
    for: b.forJoint && b.kind === "bill" ? "joint" : null,
    varies: b.varies || null,
    active: b.active,
    "last posted": b.lastPosted,
    key: b.key,
    details: b.details,
    "set aside": b.setAside ? link(b.setAside) : null,
    renews: b.renews ?? null,
    trial: b.trial && b.renews ? true : null,
  };
}

// Goals

export function goalFrom(path: string, name: string, fm: FM): { goal: Goal | null; why: string | null } {
  const target = toPence(fm.target);
  const months = Number(fm.months) > 0 ? Number(fm.months) : null;
  if ((target === null || target <= 0) && !months) return { goal: null, why: "no target" };
  const by = plain(fm.by);
  const order = Number.isFinite(Number(fm.order)) && fm.order !== null && fm.order !== undefined && fm.order !== "" ? Number(fm.order) : null;
  return {
    why: null,
    goal: {
      path, name, target: target ?? 0, by: isISO(by) || isMonth(by) ? by : null, accounts: list(fm.accounts).map(plain).filter(Boolean),
      active: fm.active === undefined || fm.active === null ? true : yes(fm.active), done: iso(fm.done), order, months,
    },
  };
}
export const goalFm = (g: Omit<Goal, "path" | "name">): FM => ({
  type: "ledger-goal", target: asNumber(g.target), by: g.by, accounts: g.accounts.map((a) => `[[${a}]]`), active: g.active ? null : false,
  done: g.done ?? null, order: g.order ?? null, months: g.months ?? null,
});

/** Lays new properties over a note's own: others stay, and an empty one is only written over a key that's there. */
export function merge(fm: FM, next: FM): void {
  for (const [k, v] of Object.entries(next)) {
    if (v === null || v === undefined || v === "") {
      if (k in fm) fm[k] = null;
    } else fm[k] = v;
  }
}
/** A new note's properties, without the empty ones. */
export const filled = (fm: FM): FM => Object.fromEntries(Object.entries(fm).filter(([, v]) => v !== null && v !== undefined && v !== ""));

// Payslips

export function payslipFrom(path: string, fm: FM): { slip: Payslip | null; why: string | null } {
  const date = iso(fm.date);
  const gross = toPence(fm.gross);
  if (!date || gross === null) return { slip: null, why: "a payslip needs its date and gross pay" };
  const p = (k: string) => toPence(fm[k]) ?? 0;
  const parts = { gross, tax: p("tax"), ni: p("national insurance"), pension: p("pension"), studentLoan: p("student loan"), other: p("other deductions") };
  const net = toPence(fm.net);
  return { why: null, slip: { path, date, employer: plain(fm.employer), ...parts, net: net ?? netOf(parts), entry: plain(fm.entry) || null } };
}
export const payslipFm = (s: Omit<Payslip, "path">): FM => ({
  type: "ledger-payslip", date: s.date, employer: s.employer || null, gross: asNumber(s.gross), tax: asNumber(s.tax),
  "national insurance": asNumber(s.ni), pension: s.pension ? asNumber(s.pension) : null, "student loan": s.studentLoan ? asNumber(s.studentLoan) : null,
  "other deductions": s.other ? asNumber(s.other) : null, net: asNumber(s.net), entry: s.entry,
});
