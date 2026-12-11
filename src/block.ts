// The `brewin-ledger` code block. `amounts: no` leaves out every figure, for a note that's shown to
// others; nothing is ever written into the note either way.

import type BrewinLedgerPlugin from "./main";
import { loggedOn, monthSummary, netWorth, rangeTotals, toSettle } from "./ledger";
import { billsToCome } from "./forecast";
import { upcoming } from "./bills";
import { money } from "./money";
import { addDays, dayLabel, monthName, monthOf, todayISO, weekStart } from "./dates";
import { C, button, meter } from "./ui";
import { SettleModal } from "./settleModal";
import { drawLocked } from "./lockModals";

export function renderBlock(el: HTMLElement, plugin: BrewinLedgerPlugin, src: string): void {
  el.empty();
  const root = el.createDiv({ cls: ["brewin-ledger", C("card"), C("block")] });
  const { store, settings } = plugin;
  const cur = (p: number) => money(p, settings.currency);
  const week = /^\s*show:\s*week\s*$/im.test(src);
  const hide = /^\s*amounts:\s*no\s*$/im.test(src);
  if (store.ready && !store.isOpen) return drawLocked(root, plugin);
  if (!store.ready || !store.started) {
    root.createDiv({ cls: C("muted"), text: store.ready ? "The ledger hasn't been started." : "Reading the notes…" });
    if (store.ready) button(root, "Open the Ledger", { on: () => void plugin.openView() });
    return;
  }
  const d = store.data();
  const today = todayISO();
  const s = monthSummary(monthOf(today), "mine", d.rows, d.ix, store.catsAt(monthOf(today)));
  const owed = toSettle(d.rows, d.ix);
  const left = s.budget === null ? null : s.budget - s.spent - billsToCome(d.bills, d.ix, today);
  const head = root.createDiv({ cls: C("card-head") });
  const title = head.createDiv({ cls: C("grow") });

  // The last seven days to today: on a Sunday, the week just gone.
  const t = rangeTotals(weekStart(today), today, d.rows, d.ix, d.cats);
  const lines: string[] = [];
  if (week) title.createDiv({ cls: C("card-title"), text: `Logged on ${t.daysLogged} of ${t.days} day${t.days === 1 ? "" : "s"} this week` });
  else if (left !== null && !hide) title.createDiv({ cls: C("card-title"), text: left < 0 ? `${cur(-left)} over budget in ${monthName(monthOf(today))}` : `${cur(left)} left to spend in ${monthName(monthOf(today))}` });
  else title.createDiv({ cls: C("card-title"), text: monthName(monthOf(today)) });
  if (week && !hide) lines.push(`${cur(t.spent)} spent`);
  if (week && left !== null && !hide) lines.push(left < 0 ? `${cur(-left)} over this month's budget` : `${cur(left)} left to spend this month`);
  if (!week && !hide) {
    lines.push(`${cur(s.spent)} spent`);
    const worth = netWorth(d.accounts, d.rows, today);
    if (worth !== null) lines.push(`net worth ${cur(worth)}`);
  }
  if (owed.rows.length) lines.push(hide ? `${owed.rows.length} shared purchases to settle` : `joint owes you ${cur(owed.total)}`);
  if (lines.length) title.createDiv({ cls: C("muted"), text: lines.join(" · ") });
  if (owed.rows.length) button(head, "Settle up", { on: () => new SettleModal(plugin.app, plugin).open() });
  if (!week && !loggedOn(d.rows, today)) button(head, "Nothing spent", { icon: "check", label: "Nothing spent today", on: () => void plugin.nothingSpent() });
  button(head, "Add", { icon: "plus", label: "Add to the ledger", on: () => plugin.quickAdd() });
  button(head, "Open", { label: "Open the Ledger", on: () => void plugin.openView() });
  if (s.budget && !hide) meter(root, ((s.budget - (left ?? 0)) / s.budget) * 100, "Budget used, with bills to come", (left ?? 0) < 0 ? "over" : "ok");

  if (!week) {
    const soon = upcoming(d.bills, today, addDays(today, 14)).slice(0, 5);
    if (soon.length) root.createDiv({ cls: C("muted"), text: "Next two weeks" });
    for (const u of soon) {
      const r = root.createDiv({ cls: C("row") });
      r.createDiv({ cls: C("grow"), text: `${u.bill.name}, ${dayLabel(u.date, today)}` });
      if (!hide) r.createDiv({ cls: C("num"), text: `${u.bill.kind === "income" ? "+" : ""}${cur(u.amount)}` });
    }
  }
}
