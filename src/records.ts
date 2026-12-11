// Account, bill and goal notes: their properties to records and back. Pure.

import { isISO, isMonth } from "./dates";
import { Account, GROUPS, OWNERS, Owner } from "./ledger";
import { Bill, BillKind, everyText, parseEvery, slug } from "./bills";
import { Goal } from "./goals";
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
    typed: plain(fm.balance) ? /^typed$/i.test(plain(fm.balance)) : values.length > 0,
    spendable: fm.spendable === undefined || fm.spendable === null ? g === "Current" || g === "Credit card" : yes(fm.spendable),
    closed: yes(fm.closed),
    checked: iso(fm.checked),
    potOf: plain(fm["pot of"]) || null,
  };
}
export function accountFm(a: Omit<Account, "path" | "name">): FM {
  return {
    type: "ledger-account",
    bank: a.bank || null,
    group: a.group,
    owner: a.owner,
    balance: a.typed ? "typed" : "entries",
    ...(a.typed ? { values: a.values.map((v) => `${v.date} ${plainMoney(v.amount)}`) } : { "opening balance": a.opening === null ? null : asNumber(a.opening), "opening date": a.openingDate }),
    rate: a.rate || null,
    spendable: a.spendable,
    ...(a.closed ? { closed: true } : {}),
    ...(a.checked ? { checked: a.checked } : {}),
    "pot of": link(a.potOf),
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
  };
}

// Goals

export function goalFrom(path: string, name: string, fm: FM): { goal: Goal | null; why: string | null } {
  const target = toPence(fm.target);
  if (target === null || target <= 0) return { goal: null, why: "no target" };
  const by = plain(fm.by);
  return { why: null, goal: { path, name, target, by: isISO(by) || isMonth(by) ? by : null, accounts: list(fm.accounts).map(plain).filter(Boolean), active: fm.active === undefined || fm.active === null ? true : yes(fm.active) } };
}
export const goalFm = (g: Omit<Goal, "path" | "name">): FM => ({ type: "ledger-goal", target: asNumber(g.target), by: g.by, accounts: g.accounts.map((a) => `[[${a}]]`), ...(g.active ? {} : { active: false }) });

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
