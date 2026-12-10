// Quick add, and changing an entry. Adding asks for the amount first; a name typed before brings back
// its category, account and whom it was for.

import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { ADJUSTMENT, TRANSFER, findAccount } from "./ledger";
import { Entry, Planned, Row, same } from "./table";
import { Payee, exact, suggest } from "./payees";
import { money, plainMoney } from "./money";
import { CHECK_NOTE, history } from "./bills";
import { addDays, isISO, niceDate, todayISO } from "./dates";
import { asNumber } from "./money";
import { newId } from "./store";
import { C, LedgerModal, accountOptions, button, categoryOptions, checkField, chip, readMoney, segments, selectField, textField } from "./ui";

type Mode = "out" | "in" | "move";
export interface Prefill {
  amount?: number;
  what?: string;
  category?: string;
  account?: string;
  /** A planned cost this pays for: ticked off when it's saved. */
  planned?: Planned;
}

export class EntryModal extends LedgerModal {
  private mode: Mode = "out";

  constructor(app: App, private plugin: BrewinLedgerPlugin, private row: Row | null, private pre: Prefill = {}) {
    super(app, row ? "Edit entry" : "Add to the ledger", "entry-window");
    if (row) this.mode = row.to ? "move" : row.amount > 0 ? "in" : "out";
  }

  onOpen(): void {
    this.draw();
  }

  private lastAccount(): string {
    const d = this.plugin.store.data();
    const hand = d.rows.filter((r) => !r.id.startsWith("bill-") && !r.to && findAccount(d.ix, r.account)?.owner === "me");
    const last = hand.reduce<Row | null>((a, r) => (!a || r.date >= a.date ? r : a), null);
    return last?.account ?? accountOptions(d.accounts)[0]?.[0] ?? "";
  }

  private draw(keep?: { amount: string; what: string; date: string }): void {
    const el = this.contentEl;
    el.empty();
    const { store, settings } = this.plugin;
    const d = store.data();
    const r = this.row;
    const today = todayISO();
    const move = this.mode === "move";

    if (!d.accounts.length) {
      el.createDiv({ cls: C("muted"), text: "Add an account first, so there's somewhere for this to go." });
      button(el, "Set up the ledger", { cta: true, on: () => { this.close(); void this.plugin.openView("worth"); } });
      return;
    }

    segments<Mode>(el, "Kind of entry", [["out", "Spent"], ["in", "Received"], ["move", "Moved"]], this.mode, (m) => {
      this.mode = m;
      this.draw({ amount: amount.value, what: what.value, date: date.value });
    });

    const big = el.createDiv({ cls: C("amount") });
    big.createSpan({ text: settings.currency });
    const amount = big.createEl("input", { attr: { type: "text", inputmode: "decimal", placeholder: "0.00", "aria-label": "Amount", autocomplete: "off" } });
    amount.value = keep?.amount ?? (r ? plainMoney(Math.abs(r.amount)) : this.pre.amount ? plainMoney(this.pre.amount) : "");
    if (r && !r.to && r.amount === 0) amount.value = "0.00";

    const what = textField(el, move ? "What for (optional)" : this.mode === "in" ? "From" : "What", keep?.what ?? r?.what ?? this.pre.what ?? "", { placeholder: move ? "Savings, cash out…" : "Shop, person, thing…" });
    const ideas = el.createDiv({ cls: C("chips") });

    const grid = el.createDiv({ cls: C("form") });
    const start = this.pre.account ?? this.lastAccount();
    const account = selectField(grid, move ? "From" : "Account", accountOptions(d.accounts, r?.account), r?.account ?? start);
    const to = move ? selectField(grid, "To", [["", "Pick an account"], ...accountOptions(d.accounts, r?.to ?? "")], r?.to ?? "") : null;
    const used = [...new Set(d.rows.map((x) => x.category))];
    const kind = this.mode === "in" ? "income" : "spending";
    // Money in can also be a refund, so both kinds are offered, the likelier first.
    const cats = this.mode === "in" ? [...categoryOptions(d.cats, "income", used), ...categoryOptions(d.cats, "spending", used).slice(1).map(([v, t]): [string, string] => [v, `Refund: ${t}`])] : categoryOptions(d.cats, kind, used);
    if (r && same(r.category, ADJUSTMENT)) cats.push([ADJUSTMENT, ADJUSTMENT]);
    const category = move ? null : selectField(grid, "Category", cats, r?.category ?? this.pre.category ?? (this.mode === "in" ? (cats[1]?.[0] ?? "") : ""));
    const date = textField(grid, "Date", keep?.date ?? r?.date ?? today, { type: "date" });
    if (!r) {
      const when = grid.createDiv({ cls: [C("chips"), C("when")] });
      for (const [t, v] of [["Today", today], ["Yesterday", addDays(today, -1)]]) chip(when, t, date.value === v, () => {
        date.value = v;
        for (const c of Array.from(when.children)) c.toggleClass("is-on", c.textContent === t);
      });
    }

    // For the joint account: only when there is one, and only from your own money.
    const hasJoint = d.accounts.some((a) => a.owner === "joint" && !a.closed);
    const joint = !move && hasJoint ? checkField(el, "For joint", r ? r.for.startsWith("joint") : false, "Bought with your money; the joint account pays you back.") : null;
    const jointRow = joint?.closest("label") ?? null;
    if (joint && r?.for === "joint settled") {
      joint.disabled = true;
      jointRow?.createSpan({ cls: C("muted"), text: "Settled" });
    }
    const syncJoint = () => jointRow?.toggleClass("is-hidden", findAccount(d.ix, account.value)?.owner !== "me");
    const settleHint = move ? el.createDiv({ cls: [C("muted"), "is-hidden"], text: "Being paid back for shared purchases? Use Settle up on the Month tab instead, so they're marked as paid." }) : null;
    const syncSettle = () => settleHint?.toggleClass("is-hidden", !(findAccount(d.ix, account.value)?.owner === "joint" && to && findAccount(d.ix, to.value)?.owner === "me" && r?.for !== "settle"));
    account.addEventListener("change", () => { syncJoint(); syncSettle(); });
    to?.addEventListener("change", syncSettle);
    syncJoint();
    syncSettle();

    const note = textField(el, "Note (optional)", r?.note === CHECK_NOTE ? "" : (r?.note ?? ""));

    // A bill whose price has changed: carry the new amount forward?
    const bill = r ? d.bills.find((b) => r.id.startsWith(`bill-${b.key}-`) && history(b, [r]).length) : undefined;
    const carry = bill && !bill.varies ? checkField(el, "Use this amount from now on", false, `Changes ${bill.name} itself as well.`) : null;
    if (r?.note === CHECK_NOTE) el.createDiv({ cls: C("callout"), text: "This one varies. Check the amount, then save." });

    let picked = !!r || !!this.pre.category;
    const fill = (p: Payee) => {
      what.value = p.what;
      if (category && (p.category || !category.value)) {
        if (!Array.from(category.options).some((o) => o.value === p.category)) category.createEl("option", { value: p.category, text: p.category });
        category.value = p.category;
      }
      if (Array.from(account.options).some((o) => o.value === p.account)) account.value = p.account;
      if (to && p.to) to.value = p.to;
      if (joint) joint.checked = p.joint;
      syncJoint();
      syncSettle();
      picked = true;
    };
    const drawIdeas = () => {
      ideas.empty();
      if (r) return;
      const fit = d.payees.filter((p) => (move ? !!p.to : !p.to && p.income === (this.mode === "in")));
      for (const p of suggest(fit, what.value, today)) {
        if (same(p.what, what.value)) continue;
        chip(ideas, p.what, false, () => {
          fill(p);
          drawIdeas();
          if (!amount.value) amount.focus();
        });
      }
    };
    what.addEventListener("input", () => {
      drawIdeas();
      const p = exact(d.payees, what.value);
      if (!picked && p && !!p.to === move && p.income === (this.mode === "in")) {
        fill(p);
        picked = false;
      }
    });
    category?.addEventListener("change", () => (picked = true));
    drawIdeas();

    const save = async (): Promise<boolean> => {
      const a = readMoney(amount);
      if (a === null) return false;
      if (a <= 0 && !r) return void new Notice("Type an amount above zero. Spent or Received says which way it went."), amount.focus(), false;
      if (!isISO(date.value)) return void new Notice("Pick a date."), false;
      if (!account.value) return void new Notice("Pick an account."), false;
      if (move && (!to!.value || same(to!.value, account.value))) return void new Notice("Pick two different accounts."), false;
      if (!move && !what.value.trim()) return void new Notice("Say what it was."), what.focus(), false;
      const mine = findAccount(d.ix, account.value)?.owner === "me";
      const e: Entry = {
        date: date.value,
        amount: this.mode === "out" ? -Math.abs(a) : Math.abs(a),
        what: what.value.trim() || (move ? `To ${to!.value}` : ""),
        category: move ? TRANSFER : category!.value,
        account: account.value,
        to: move ? to!.value : null,
        for: move ? (r?.for === "settle" ? "settle" : "") : joint?.checked && mine ? (r?.for === "joint settled" ? "joint settled" : "joint") : "",
        note: note.value.trim(),
        id: r?.id || newId(),
      };
      if (r) {
        await store.change(r, e);
        if (carry?.checked && bill) await store.updateNote(bill.path, { amount: asNumber(Math.abs(e.amount)) }, `edit ${e.what}`);
        return true;
      }
      await store.add(e);
      if (this.pre.planned) await store.changePlanned(this.pre.planned, { ...this.pre.planned, done: true });
      this.pre = {};
      new Notice(`${e.what}: ${money(Math.abs(e.amount), settings.currency)}${e.date === today ? "" : `, ${niceDate(e.date)}`}`);
      return true;
    };
    const foot = this.foot({ text: "Save", act: save }, r ? { text: "Delete", act: () => store.remove(r) } : undefined);
    if (!r) {
      const more = button(foot, "Save and add another", {
        on: () => void this.run(async () => {
          if (await save()) this.draw({ amount: "", what: "", date: date.value });
          return false;
        }),
      });
      foot.prepend(more);
    }
    window.setTimeout(() => amount.focus(), 50);
  }
}
