// The windows for what stays: accounts, bills, goals, planned costs, the budget, and first set-up.

import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { Account, CREDIT, GROUPS, OWNERS, PERSON, OWNER_LABEL, Owner, accountEntries, balance, canSplit, findAccount, inPots, isSetUp, potsOf, startOf, whole } from "./ledger";
import { BILL_KIND_LABEL, RHYTHMS, Bill, BillKind, everyLabel, everyText, history, nextDate, parseEvery, slug } from "./bills";
import { Goal } from "./goals";
import { accountFm, billFm, goalFm } from "./records";
import { Category, Kind, Planned, same } from "./table";
import { money, plainMoney, toPence } from "./money";
import { isISO, monthName, niceDate, todayISO } from "./dates";
import { LedgerStore } from "./store";
import { EntryModal } from "./entryModal";
import { CsvModal, checkable } from "./csvModal";
import { CARRY_WORDS, CarryMode } from "./carry";
import { needsSettingAside } from "./setaside";
import { cardDue } from "./card";
import { withRate } from "./interest";
import { LoanState, isDebt, isLoan, loanState, overpay } from "./loan";
import { fromUnits, growthOf } from "./invest";
import { monthlySpending } from "./goals";
import { ReconcileModal, reconcilable } from "./reconcileModal";
import { averageMonths } from "./forecast";
import { ISA_KINDS, IsaKind } from "./isa";
import { renewalTask } from "./renewals";
import { creditState, isCredit, topUpFrom } from "./credit";
import { plannerApi } from "./planner";
import { NeedKind } from "./needs";
import { C, LedgerModal, accountOptions, button, categoryOptions, checkField, chip, iconButton, potLabel, readMoney, segments, selectField, sure, tappable, textField } from "./ui";

/** What you owe on a card is typed as a plain figure and kept as a minus. */
export const isCard = (group: string): boolean => group === "Credit card";

export class AccountModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin, private account: Account | null, private preset = "") {
    super(app, account?.name ?? (preset === PERSON ? "New person" : "New account"));
  }
  /** A loan: what's left, the next payment split, when it ends, and what paying more saves. */
  private drawLoan(box: HTMLElement, s: LoanState, extra: number): void {
    const cur = (p: number) => money(p, this.plugin.settings.currency);
    box.empty();
    box.createDiv({ cls: C("card-title"), text: "Paying it off" });
    const line = (k: string, v: string) => {
      const r = box.createDiv({ cls: C("row") });
      r.createDiv({ cls: C("grow"), text: k });
      r.createDiv({ cls: C("num"), text: v });
    };
    line("Left to pay", cur(s.owed));
    if (!s.payment) return void box.createDiv({ cls: C("muted"), text: "Add a regular transfer into it, or type its monthly payment below, to see when it's paid off." });
    line(`A month${s.fromBills ? ", from regular transfers" : ""}`, cur(s.payment));
    line("Next payment", `${cur(s.plan.first.interest)} interest · ${cur(s.plan.first.capital)} off`);
    if (s.plan.months === null) return void box.createDiv({ cls: [C("callout"), "is-over"], text: "The payment doesn't cover the interest, so it never gets paid off." });
    line("Paid off", s.ends ? `${monthName(s.ends)} (${s.plan.months} months)` : "");
    line("Interest still to pay", cur(s.plan.interest));
    if (!s.rate) box.createDiv({ cls: C("muted"), text: "No interest rate set: add it below to see the interest." });
    box.createDiv({ cls: C("muted"), text: "Now and then, type what the lender says is owed: the difference goes in as an Adjustment." });
    const chips = box.createDiv({ cls: C("chips") });
    chips.setAttr("aria-label", "Pay more each month");
    for (const v of [0, 5000, 10000, 20000, 50000]) chip(chips, v ? `+${cur(v)}` : "As now", extra === v, () => this.drawLoan(box, s, v));
    const o = extra ? overpay(s, extra) : null;
    if (o) box.createDiv({ cls: C("muted"), text: `${cur(extra)} more a month: paid off ${o.monthsSooner} month${o.monthsSooner === 1 ? "" : "s"} sooner, with ${cur(o.saved)} less interest. Nothing is changed.` });
  }

  private drawEntries(box: HTMLElement, a: Account, hasPots: boolean, limit: number): void {
    box.empty();
    accountEntriesCard(box, this.plugin, a, hasPots, limit, () => this.close(), (n) => this.drawEntries(box, a, hasPots, n));
  }

  /** Credit at a service: its coming renewals, which the credit covers, and a top-up when it won't. */
  private drawRenewals(box: HTMLElement, a: Account, reopen: (m: LedgerModal) => void): void {
    const { store, settings } = this.plugin;
    const cur = (p: number) => money(p, settings.currency);
    const today = todayISO();
    const d = store.data();
    const s = creditState(a, d.rows, d.bills, today);
    box.createDiv({ cls: C("card-title"), text: "Renewals" });
    const renewals = s.uses.filter((u) => u.change < 0);
    if (!renewals.length) box.createDiv({ cls: C("muted"), text: "None paid from it yet. Add each renewal as a bill paid from this account, and the Ledger warns before the credit won't cover it." });
    for (const u of renewals.slice(0, 4)) {
      const r = box.createDiv({ cls: C("entry") });
      const m = r.createDiv({ cls: C("grow") });
      m.createDiv({ cls: C("entry-what"), text: u.bill.name });
      m.createDiv({ cls: C("muted"), text: `${niceDate(u.date, today)} · ${u.short ? `${cur(u.short)} short` : "covered"}` });
      r.createDiv({ cls: [C("num"), ...(u.short ? ["is-over"] : [])], text: cur(-u.change) });
      tappable(r, `${u.bill.name}, ${cur(-u.change)} on ${niceDate(u.date, today)}, ${u.short ? `${cur(u.short)} short` : "covered"}`, () => reopen(new BillModal(this.app, this.plugin, u.bill)));
    }
    if (renewals.length > 4) box.createDiv({ cls: C("muted"), text: `And ${renewals.length - 4} more after that.` });
    const f = s.firstShort;
    if (f) {
      box.createDiv({ cls: [C("callout"), "is-over"], text: `${cur(s.now)} of credit won't cover ${f.bill.name} on ${niceDate(f.date, today)}: ${cur(f.short)} short.` });
      button(box, `Top up ${cur(f.short)}`, { icon: "plus", on: () => reopen(new EntryModal(this.app, this.plugin, null, { move: true, to: a.name, account: topUpFrom(a, d.accounts, d.rows, today)?.name, amount: f.short, what: "Top up" })) });
    } else if (renewals.length) {
      const lastOne = renewals[renewals.length - 1];
      box.createDiv({ cls: C("muted"), text: `The credit covers every renewal set, to ${niceDate(lastOne.date, today)}, with ${cur(lastOne.after)} left.` });
    }
    button(box, "Add a renewal", { icon: "plus", cls: C("link"), on: () => reopen(new BillModal(this.app, this.plugin, null, "bill", a.name)) });
  }

  onOpen(): void {
    const { store, settings } = this.plugin;
    const a = this.account;
    const el = this.contentEl;
    const today = todayISO();
    const ready = !!a && isSetUp(a);
    const all = store.data().accounts;
    const rows = store.data().rows;
    const pots = a ? potsOf(a, all) : [];
    const held = a ? inPots(a, all, rows, today) : 0;
    const now = a ? whole(a, all, rows, today) : null;
    const reopen = (m: LedgerModal) => {
      this.close();
      m.open();
    };

    // A Metals account's worth comes from its lots, so there's nothing to type or check here.
    if (a && ready && now !== null && a.metals) {
      el.createDiv({ cls: C("hero-figure"), text: money(now, settings.currency) });
      el.createDiv({ cls: C("muted"), text: "What the metal you hold is worth at the last spot price, or what it cost when there is none. Each purchase is its own note; the Metals tab lists them." });
      button(el.createDiv({ cls: C("chips") }), "Open the Metals tab", { icon: "coins", on: () => (this.close(), void this.plugin.openView("metals")) });
    }
    if (a && ready && now !== null && !a.metals) {
      el.createDiv({ cls: C("hero-figure"), text: money(now, settings.currency) });
      const box = el.createDiv({ cls: C("card") });
      const sign = isDebt(a.group) ? -1 : 1;
      box.createDiv({ cls: C("card-title"), text: a.typed ? "What's it worth now?" : isCredit(a) ? "Does this match the service?" : "Does this match the bank?" });
      box.createDiv({ cls: C("muted"), text: a.typed ? `Last typed ${niceDate(a.values[a.values.length - 1].date)}.` : `${a.checked ? `Last checked ${niceDate(a.checked)}. ` : ""}Any difference is added as an Adjustment, so you can see it.${pots.length ? " Type the whole amount, pots included." : a.potOf ? " To put money in or take it out, use Move money." : ""}` });
      const line = box.createDiv({ cls: C("inline") });
      const actual = textField(line, isCard(a.group) ? "Owed on the card today" : isDebt(a.group) ? "Owed today" : a.group === PERSON ? "What they owe you today (minus: you owe them)" : isCredit(a) ? "Credit today" : a.typed ? "Worth today" : "Balance today", "", { money: true, placeholder: plainMoney(now * sign) });
      // Held in units: the price per unit gives the worth.
      const price = a.typed && a.units ? textField(line, `Or price per unit (${a.units} units)`, "", { money: true, placeholder: "0.00" }) : null;
      price?.addEventListener("input", () => {
        const p = toPence(price.value);
        actual.value = p === null || !a.units ? "" : plainMoney(fromUnits(a.units, p));
      });
      button(line, a.typed ? "Update" : "Check", {
        on: () => void this.run(async () => {
          const v = readMoney(actual);
          if (v === null) return false;
          if (a.typed) await store.updateNote(a.path, { values: [...a.values.filter((x) => x.date !== today), { date: today, amount: startOf(a, v - held, rows, today) }].map((x) => `${x.date} ${plainMoney(x.amount)}`) }, `the value of ${a.name}`);
          else {
            const diff = await store.check(a, v * sign);
            new Notice(diff ? `${money(Math.abs(diff), settings.currency)} ${diff > 0 ? "more" : "less"} than the entries say. Added as an Adjustment.` : "It matches.");
          }
          return true;
        }),
      });
    }

    if (a && ready && reconcilable(a)) {
      const last = a.agreed[a.agreed.length - 1];
      button(el, last ? `Check against a statement (agreed to ${niceDate(last.date)})` : "Check against a statement", { icon: "list-checks", cls: C("link"), on: () => {
        this.close();
        new ReconcileModal(this.app, this.plugin, a).open();
      } });
    }
    const g = a && ready ? growthOf(a, rows, today) : null;
    if (a && g && g.paidIn > 0) {
      const box = el.createDiv({ cls: C("card") });
      box.createDiv({ cls: C("card-title"), text: "Paid in and growth" });
      const line = (k: string, v: string) => {
        const r = box.createDiv({ cls: C("row") });
        r.createDiv({ cls: C("grow"), text: k });
        r.createDiv({ cls: C("num"), text: v });
      };
      line("Paid in", money(g.paidIn, settings.currency));
      line(g.growth >= 0 ? "Growth" : "Fallen", `${g.growth >= 0 ? "+" : "−"}${money(Math.abs(g.growth), settings.currency)}${g.pct === null ? "" : ` (${g.pct >= 0 ? "+" : ""}${g.pct}%)`}`);
      box.createDiv({ cls: C("muted"), text: "Paid in is the first value typed, or the figure below, plus money moved in since, less money taken out." });
    }
    if (a && pots.length) {
      const box = el.createDiv({ cls: C("card") });
      box.createDiv({ cls: C("card-title"), text: "Pots" });
      const row = (name: string, amount: number | null, on?: () => void) => {
        const r = box.createDiv({ cls: C("entry") });
        r.createDiv({ cls: [C("grow"), C("entry-what")], text: name });
        r.createDiv({ cls: C("num"), text: amount === null ? "–" : money(amount, settings.currency) });
        if (on) tappable(r, name, on);
      };
      for (const p of pots.filter((x) => !x.closed || balance(x, rows, today))) row(p.name, balance(p, rows, today), () => reopen(new AccountModal(this.app, this.plugin, p)));
      row("Not in a pot", balance(a, rows, today));
    }
    const ls = a && ready && isLoan(a.group) ? loanState(a, rows, store.data().bills, today) : null;
    if (a && ls) this.drawLoan(el.createDiv({ cls: C("card") }), ls, 0);
    const cd = a?.card && ready ? cardDue(a, a.card, rows, today) : null;
    if (a && cd) {
      const box = el.createDiv({ cls: C("card") });
      box.createDiv({ cls: C("card-title"), text: `Statement of ${niceDate(cd.statement, today)}` });
      const line = (k: string, v: string) => {
        const r = box.createDiv({ cls: C("row") });
        r.createDiv({ cls: C("grow"), text: k });
        r.createDiv({ cls: C("num"), text: v });
      };
      line("Owed on it", money(cd.owed, settings.currency));
      if (cd.paid) line("Paid since", money(cd.paid, settings.currency));
      line(cd.left ? `To pay by ${niceDate(cd.due, today)}` : "Paid", cd.left ? money(cd.left, settings.currency) : "✓");
      box.createDiv({ cls: C("muted"), text: `${money(cd.next.soFar, settings.currency)} on the next one so far, made up on ${niceDate(cd.next.statement, today)} and due ${niceDate(cd.next.due, today)}.` });
      if (cd.left && a.card?.from) button(box, `Pay ${money(cd.left, settings.currency)} from ${a.card.from}`, { icon: "arrow-right-left", on: () => reopen(new EntryModal(this.app, this.plugin, null, { move: true, account: a.card!.from!, to: a.name, amount: cd.left, what: "Card payment" })) });
    }
    if (a && ready && isCredit(a)) this.drawRenewals(el.createDiv({ cls: C("card") }), a, reopen);
    if (a && ready) this.drawEntries(el.createDiv({ cls: C("card") }), a, pots.length > 0, 10);
    if (a && !a.closed) {
      const acts = el.createDiv({ cls: C("chips") });
      if (isCredit(a)) button(acts, "Top up", { icon: "plus", on: () => reopen(new EntryModal(this.app, this.plugin, null, { move: true, to: a.name, account: topUpFrom(a, all, rows, today)?.name, what: "Top up" })) });
      else if (all.filter((x) => !x.closed).length > 1) button(acts, "Move money", { icon: "arrow-right-left", on: () => reopen(new EntryModal(this.app, this.plugin, null, { move: true, account: a.name })) });
      if (canSplit(a)) button(acts, "New pot", { icon: "plus", on: () => reopen(new PotModal(this.app, this.plugin, a.name)) });
      if (checkable([a]).length && !isCredit(a)) button(acts, "Check a bank file", { icon: "file-check", on: () => reopen(new CsvModal(this.app, this.plugin, a.name)) });
    }

    const form = el.createDiv({ cls: C("form") });
    const name = textField(form, "Name", a?.name ?? "");
    // Any account can become a pot in another, unless it has pots of its own.
    const parents = a && !pots.length && a.group !== "Credit card" && !isCredit(a) ? all.filter((x) => canSplit(x) && x !== a) : [];
    const part = a && (a.potOf || parents.length) ? selectField(form, "Part of", [["", "Nothing: its own account"], ...parents.map((x): [string, string] => [x.name, x.name])], a.potOf ?? "") : null;
    const partHint = el.createDiv({ cls: [C("muted"), "is-hidden"] });
    const bank = textField(form, "Bank (optional)", a?.bank ?? "");
    const bankLabel = bank.parentElement!.querySelector("span")!;
    const licence = textField(form, "Banking licence, if shared (optional)", a?.licence ?? "", { placeholder: "The bank it's a brand of" });
    const group = selectField(form, "Group", GROUPS.map((g) => [g, g]), a?.group ?? (this.preset || "Current"));
    const creditHint = el.createDiv({ cls: [C("muted"), "is-hidden"], text: "Money paid in ahead to a service, which its renewals come out of. Top it up with Move money and make each renewal a bill paid from it: the Ledger warns before the credit runs out." });
    const owner = selectField(form, "Whose", OWNERS.map((o) => [o, OWNER_LABEL[o]]), a?.owner ?? "me");
    const typed = selectField(form, "Balance", [["entries", "From entries"], ["typed", "Typed in"]], a?.typed ? "typed" : "entries");
    const pastRates = a?.rates?.length ? [...a.rates].reverse() : [];
    const rate = textField(form, "Interest, % a year", a?.rate && a.rate !== findAccount(store.data().ix, a.potOf)?.rate ? String(a.rate) : "", { money: true });
    const opening = textField(form, "", a?.opening === null || a?.opening === undefined ? "" : plainMoney(isDebt(a.group) ? -a.opening : a.opening), { money: true });
    const openLabel = opening.parentElement!.querySelector("span")!;
    const openingDate = textField(form, "On", a?.openingDate ?? today, { type: "date" });
    const isa = selectField(form, "Kind of ISA", (Object.keys(ISA_KINDS) as IsaKind[]).map((k) => [k, ISA_KINDS[k]]), a?.isa ?? (a?.typed ? "stocks" : "cash"));
    const units = textField(form, "Units held (optional)", a?.units ? String(a.units) : "", { money: true });
    const paidIn = textField(form, "Paid in at the start (optional)", a?.paidIn === null || a?.paidIn === undefined ? "" : plainMoney(a.paidIn), { money: true, placeholder: "The first value" });
    const pay = textField(form, "Monthly payment", a?.payment ? plainMoney(a.payment) : "", { money: true, placeholder: "From a regular transfer" });
    const sDay = textField(form, "Statement day", a?.card ? String(a.card.statementDay) : "", { placeholder: "e.g. 3" });
    const pDay = textField(form, "Payment due day", a?.card ? String(a.card.paymentDay) : "", { placeholder: "e.g. 28" });
    const payFrom = selectField(form, "Paid from", [["", "Not set"], ...accountOptions(all.filter((x) => x !== a && !x.potOf && x.group !== "Credit card"), a?.card?.from ?? "")], a?.card?.from ?? "");
    for (const i of [sDay, pDay]) i.inputMode = "numeric";
    if (pastRates.length > 1) el.createDiv({ cls: C("muted"), text: `Rates kept: ${pastRates.map((r) => `${r.rate}% from ${niceDate(r.date, today)}`).join(" · ")}. A change counts from today.` });
    const spendable = checkField(el, "Everyday money", a ? a.spendable : true, "Counts in the balance on the Ahead tab. Leave off for savings.");
    const closed = a ? checkField(el, "Closed", a.closed, a.potOf ? `Kept for its history. What's left in it goes back to ${a.potOf}.` : "Kept for its history, but not offered for new entries.") : null;
    const sync = () => {
      const credit = group.value === CREDIT;
      openLabel.textContent = typed.value === "typed" ? "Worth now" : isDebt(group.value) ? "Owed when you started" : group.value === PERSON ? "They owe you (minus: you owe them)" : credit ? "Credit when you started" : "Balance when you started";
      bankLabel.textContent = credit ? "Service (optional)" : "Bank (optional)";
      creditHint.toggleClass("is-hidden", !credit);
      const pot = !!part?.value;
      for (const i of [bank, group, owner, typed]) i.parentElement!.toggleClass("is-hidden", pot);
      partHint.toggleClass("is-hidden", !pot || part!.value === a?.potOf);
      if (pot) partHint.textContent = `${part!.value}'s total will have this money added. If the figure you gave for ${part!.value} already had it in, open ${part!.value} afterwards and type its whole balance: the difference comes off.`;
      rate.placeholder = pot ? String(findAccount(store.data().ix, part!.value)?.rate || "") : "";
      // A typed account that's going already is updated in the box above.
      for (const i of [opening, openingDate]) i.parentElement!.toggleClass("is-hidden", typed.value === "typed" && ready && !!a?.typed);
      for (const i of [sDay, pDay, payFrom]) i.parentElement!.toggleClass("is-hidden", !isCard(group.value) || pot);
      pay.parentElement!.toggleClass("is-hidden", !isLoan(group.value) || pot);
      for (const i of [units, paidIn]) i.parentElement!.toggleClass("is-hidden", typed.value !== "typed" || pot);
      isa.parentElement!.toggleClass("is-hidden", group.value !== "ISA" || pot);
      licence.parentElement!.toggleClass("is-hidden", pot || isDebt(group.value) || ["Investment", "Pension", PERSON].includes(group.value));
      // Someone you lend to: no bank, no interest, and not money to spend.
      const person = group.value === PERSON;
      for (const i of [bank, typed, rate]) if (person) i.parentElement!.addClass("is-hidden");
      if (!pot) for (const i of [bank, typed]) if (!person) i.parentElement!.removeClass("is-hidden");
      if (!person) rate.parentElement!.removeClass("is-hidden");
      spendable.parentElement?.toggleClass("is-hidden", person || credit);
      if (person || credit) spendable.checked = false;
      // Credit at a service: from entries, no interest, no banking licence.
      if (credit) for (const i of [typed, rate, licence]) i.parentElement!.addClass("is-hidden");
      if (credit) typed.value = "entries";
      if (a?.metals) for (const i of [typed, rate, opening, openingDate, units, paidIn, licence]) i.parentElement!.addClass("is-hidden");
    };
    group.addEventListener("change", () => {
      if (!a) spendable.checked = ["Current", "Credit card"].includes(group.value);
      sync();
    });
    typed.addEventListener("change", sync);
    part?.addEventListener("change", sync);
    sync();

    this.foot(
      {
        text: "Save",
        act: async () => {
          if (!name.value.trim()) return void new Notice("Give it a name."), false;
          const isTyped = typed.value === "typed";
          const o = readMoney(opening, "an amount", true);
          if (o === null && opening.value.trim()) return false;
          const signed = o === null ? null : isDebt(group.value) && !isTyped ? -o : o;
          const date = isISO(openingDate.value) ? openingDate.value : today;
          const next: Account = {
            path: a?.path ?? "", agreed: a?.agreed ?? [], name: name.value.trim(), bank: bank.value.trim(), group: group.value, owner: owner.value as Owner,
            typed: isTyped, values: isTyped ? (a?.typed && a.values.length ? a.values : signed === null ? [] : [{ date, amount: signed }]) : [],
            opening: isTyped ? null : signed, openingDate: isTyped || signed === null ? null : date,
            rate: Number(rate.value.replace("%", "")) || 0, spendable: spendable.checked, closed: closed?.checked ?? false, checked: a?.checked ?? null, potOf: part?.value || null,
            card: null,
            isa: group.value === "ISA" ? (isa.value as IsaKind) : null,
            licence: licence.value.trim() || null,
            units: isTyped && Number(units.value) > 0 ? Number(units.value) : null,
            paidIn: isTyped && paidIn.value.trim() ? toPence(paidIn.value) : null,
            payment: isLoan(group.value) && pay.value.trim() ? Math.abs(toPence(pay.value) ?? 0) || null : null,
            rates: a ? withRate(a, Number(rate.value.replace("%", "")) || 0, today) : [],
            ...(a?.metals ? { metals: true } : {}),
          };
          if (isCard(group.value)) {
            const day = (i: HTMLInputElement) => (i.value.trim() ? Number(i.value.trim()) : null);
            const s = day(sDay);
            const p = day(pDay);
            const bad = [s, p].some((x) => x !== null && (!Number.isInteger(x) || x < 1 || x > 31));
            if (bad || (s === null) !== (p === null)) return void new Notice("Give both days as a number from 1 to 31, or neither."), false;
            next.card = s !== null && p !== null ? { statementDay: s, paymentDay: p, from: payFrom.value || null } : null;
          }
          if (a && next.closed && !a.closed && pots.some((p) => !p.closed)) return void new Notice("Close its pots first."), false;
          if (!a) await store.createNote("accounts", next.name, accountFm(next));
          else {
            // Closing a pot puts what's left back in its account.
            const left = next.closed && !a.closed && next.potOf ? balance(a, rows, today) : null;
            if (left) await (left > 0 ? store.shift(a.name, next.potOf!, left, `edit ${a.name}`) : store.shift(next.potOf!, a.name, -left, `edit ${a.name}`));
            await store.updateNote(a.path, { ...accountFm(next), closed: next.closed || null }, `edit ${a.name}`);
            await store.renameNote(a.path, next.name);
          }
          return true;
        },
      },
      a && !pots.length && !rows.some((r) => same(r.account, a.name) || (r.to && same(r.to, a.name))) ? { text: "Delete", ask: `Delete ${a.name}?`, act: () => store.trashNote(a.path) } : undefined,
    );
  }
}

/** Draws an account's entries with its running balance; adds to `account`'s window. */
function accountEntriesCard(box: HTMLElement, plugin: BrewinLedgerPlugin, a: Account, hasPots: boolean, limit: number, close: () => void, more: (n: number) => void): void {
  const list = accountEntries(a, plugin.store.data().rows);
  const cur = (p: number) => money(p, plugin.settings.currency);
  const today = todayISO();
  const head = box.createDiv({ cls: C("card-head") });
  head.createDiv({ cls: C("card-title"), text: "Entries" });
  head.createDiv({ cls: C("muted"), text: list.length ? "balance after each" : "" });
  if (hasPots) box.createDiv({ cls: C("muted"), text: "Money not in a pot. Each pot has its own." });
  if (!list.length) box.createDiv({ cls: C("muted"), text: "Nothing logged here yet." });
  for (const { row: r, change, after } of list.slice(0, limit)) {
    const e = box.createDiv({ cls: C("entry") });
    const main = e.createDiv({ cls: C("grow") });
    main.createDiv({ cls: C("entry-what"), text: r.what || (r.to ? "Moved" : "No name") });
    main.createDiv({ cls: C("muted"), text: [niceDate(r.date, today), r.to ? (same(r.account, a.name) ? `to ${r.to}` : `from ${r.account}`) : r.category || "No category"].join(" · ") });
    const nums = e.createDiv({ cls: C("nums") });
    nums.createDiv({ cls: [C("num"), ...(change > 0 ? ["is-in"] : [])], text: `${change > 0 ? "+" : ""}${cur(change)}` });
    nums.createDiv({ cls: [C("num"), C("muted")], text: after === null ? "–" : cur(after) });
    tappable(e, `Edit ${r.what || "entry"}, ${niceDate(r.date, today)}, ${cur(change)}${after === null ? "" : `, then ${cur(after)}`}`, () => {
      close();
      new EntryModal(plugin.app, plugin, r).open();
    });
  }
  if (list.length > limit) button(box, `Show ${Math.min(30, list.length - limit)} more`, { on: () => more(limit + 30) });
}

/** A new pot in an account, with what goes in it. */
export class PotModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin, private parent = "") {
    super(app, "New pot");
  }
  onOpen(): void {
    this.draw();
  }
  private draw(): void {
    const { store, settings } = this.plugin;
    const d = store.data();
    const el = this.contentEl;
    const today = todayISO();
    el.empty();
    const parents = accountOptions(d.accounts.filter(canSplit));
    if (!parents.length) {
      el.createDiv({ cls: C("muted"), text: "A pot is part of an account, so add the account first." });
      button(el, "New account", { cta: true, on: () => { this.close(); new AccountModal(this.app, this.plugin, null).open(); } });
      return;
    }
    el.createDiv({ cls: C("muted"), text: "A pot sets aside part of an account. Each has its own balance, and the account shows them all added up." });
    const form = el.createDiv({ cls: C("form") });
    const part = selectField(form, "Part of", [["", "Pick an account"], ...parents], this.parent || (parents.length === 1 ? parents[0][0] : ""));
    const name = textField(form, "Name", "", { placeholder: "Holiday, emergency fund…" });
    const amount = textField(form, "Put in now (optional)", "", { money: true, placeholder: "0.00" });
    const from = selectField(form, "Where it comes from", [["move", ""], ["new", "Not in the Ledger yet"]], "move");
    const hint = el.createDiv({ cls: C("muted") });
    const spendable = checkField(el, "Everyday money", false, "Counts in the balance on the Ahead tab. Leave off for money you've set aside.");
    const account = () => findAccount(d.ix, part.value);
    const free = () => (account() ? balance(account()!, d.rows, today) : null);
    const sync = () => {
      const a = account();
      const f = free();
      from.options[0].text = a ? `Already in ${a.name}` : "Already in the account";
      hint.textContent = !a ? "" : f === null ? `${a.name} has no balance yet, so this can only be new money.` : from.value === "move" ? `${money(f, settings.currency)} of ${a.name} isn't in a pot.` : `Adds to ${a.name}'s total and your net worth.`;
      from.options[0].disabled = !!a && f === null;
      if (from.options[0].disabled) from.value = "new";
    };
    part.addEventListener("change", sync);
    from.addEventListener("change", sync);
    sync();

    const save = async (): Promise<boolean> => {
      const a = account();
      if (!a) return void new Notice("Pick the account it's part of."), false;
      if (!name.value.trim()) return void new Notice("Give the pot a name."), name.focus(), false;
      const v = readMoney(amount, "an amount", true);
      if (v === null && amount.value.trim()) return false;
      const put = v ?? 0;
      if (put < 0) return void new Notice("Type an amount above zero."), amount.focus(), false;
      const move = from.value === "move";
      if (move && put > (free() ?? 0)) return void new Notice(`Only ${money(free() ?? 0, settings.currency)} of ${a.name} isn't in a pot.`), amount.focus(), false;
      await store.addPot({ name: name.value.trim(), bank: a.bank, group: a.group, owner: a.owner, potOf: a.name, agreed: [], typed: false, values: [], opening: 0, openingDate: today, rate: 0, spendable: spendable.checked, closed: false, checked: null }, put, move, today);
      this.parent = a.name;
      return true;
    };
    const foot = this.foot({ text: "Save", act: save });
    foot.prepend(button(foot, "Save and add another", {
      on: () => void this.run(async () => {
        const made = name.value.trim();
        if (await save()) {
          new Notice(`Added ${made}.`);
          this.draw();
        }
        return false;
      }),
    }));
    window.setTimeout(() => name.focus(), 50);
  }
}

export class BillModal extends LedgerModal {
  private kind: BillKind;
  constructor(app: App, private plugin: BrewinLedgerPlugin, private bill: Bill | null, kind: BillKind = "bill", private from = "") {
    super(app, bill?.name ?? (kind === "transfer" ? "New regular transfer" : kind === "income" ? "New regular income" : "New bill"));
    this.kind = bill?.kind ?? kind;
  }
  onOpen(): void {
    this.draw();
  }

  private draw(): void {
    const { store, settings } = this.plugin;
    const d = store.data();
    const b = this.bill;
    const el = this.contentEl;
    const today = todayISO();
    el.empty();

    if (b && !b.active && !b.lastPosted) el.createDiv({ cls: C("callout"), text: "A draft. Check the amount and the next date, then start it." });
    segments<BillKind>(el, "Kind", (Object.keys(BILL_KIND_LABEL) as BillKind[]).map((k) => [k, BILL_KIND_LABEL[k]]), this.kind, (k) => {
      this.kind = k;
      this.draw();
    });
    const form = el.createDiv({ cls: C("form") });
    const name = textField(form, this.kind === "transfer" ? "Name (optional)" : "Name", b?.name ?? "");
    const amount = textField(form, "Amount", b?.amount ? plainMoney(b.amount) : "", { money: true, placeholder: "0.00" });
    const every = selectField(form, "How often", RHYTHMS.map((e) => [e, everyLabel(parseEvery(e)!)]), b ? everyText(b.every) : "month");
    const next = b?.starts ? (nextDate(b, today) ?? b.starts) : "";
    const starts = textField(form, "Next date", next, { type: "date" });
    const account = selectField(form, this.kind === "income" ? "Into" : "From", accountOptions(d.accounts, b?.account), b?.account || this.from || (accountOptions(d.accounts)[0]?.[0] ?? ""));
    const to = this.kind === "transfer" ? selectField(form, "To", [["", "Pick an account"], ...accountOptions(d.accounts, b?.to ?? "")], b?.to ?? "") : null;
    const category = this.kind === "transfer" ? null : selectField(form, "Category", categoryOptions(d.cats, this.kind === "income" ? "income" : "spending", d.rows.map((r) => r.category)), b?.kind === this.kind ? b.category : "");
    const weekend = selectField(form, "If on a weekend", [["", "No change"], ["before", "Friday before"], ["after", "Monday after"]], b?.weekend ?? "");
    const ends = textField(form, "Ends (optional)", b?.ends ?? "", { type: "date" });
    // A bill that comes round less often than every two months: where its money is put by.
    const aside = this.kind === "bill" ? selectField(form, "Set aside in", [["", "Nowhere"], ...accountOptions(d.accounts.filter((a) => a.owner !== "other"), b?.setAside ?? "")], b?.setAside ?? "") : null;
    const showAside = () => aside?.parentElement?.toggleClass("is-hidden", !needsSettingAside({ kind: "bill", active: true, every: parseEvery(every.value)! }));
    every.addEventListener("change", showAside);
    showAside();
    const renews = this.kind === "bill" ? textField(form, "Contract or trial ends (optional)", b?.renews ?? "", { type: "date" }) : null;
    const varies = checkField(el, "The amount varies", b?.varies ?? false, "Each posting asks you to check it.");
    const trial = renews ? checkField(el, "It's a free trial", b?.trial ?? false, "Warned a week before it starts charging, rather than a month before a contract ends.") : null;
    const planner = renews ? plannerApi(this.app) : null;
    const remind = planner ? checkField(el, "Remind me in Brewin Planner", false, "The task says only that something in the Ledger needs a look, not which bill: Planner tasks are kept in git.") : null;
    const showEnd = () => {
      for (const c of [trial, remind]) c?.parentElement?.toggleClass("is-hidden", !isISO(renews?.value ?? ""));
    };
    renews?.addEventListener("input", showEnd);
    renews?.addEventListener("change", showEnd);
    showEnd();
    const joint = this.kind === "bill" && d.accounts.some((a) => a.owner === "joint") ? checkField(el, "For joint", b?.forJoint ?? false, "Paid from your account, and the joint account pays you back.") : null;
    const on = b && (b.active || b.lastPosted) ? checkField(el, "Active", b.active, "Off: nothing is posted, and it isn't in the months ahead.") : null;

    if (b) {
      const past = history(b, d.rows).slice(-6).reverse();
      if (past.length) el.createDiv({ cls: C("muted"), text: `Posted: ${past.map((h) => `${niceDate(h.date)} ${money(h.amount, settings.currency)}`).join(" · ")}` });
      if (b.details) el.createDiv({ cls: C("muted") }).createEl("a", { text: `Open ${b.details.replace(/^\[\[|\]\]$/g, "").split("|").pop()!.split("/").pop()!}`, href: "#" }).addEventListener("click", (e) => {
        e.preventDefault();
        this.close();
        void this.app.workspace.openLinkText(b.details!.replace(/^\[\[|\]\]$/g, "").split("|")[0], b.path, "tab");
      });
    }

    this.foot(
      {
        text: b && !b.active && !b.lastPosted ? "Start" : "Save",
        act: async () => {
          if (this.kind === "transfer" && !name.value.trim() && to!.value) name.value = `To ${to!.value}`;
          if (!name.value.trim()) return void new Notice("Give it a name."), false;
          const a = readMoney(amount);
          if (a === null) return false;
          if (!isISO(starts.value)) return void new Notice("Pick its next date."), false;
          if (this.kind === "transfer" && (!to!.value || same(to!.value, account.value))) return void new Notice("Pick two different accounts."), false;
          const active = on ? on.checked : true;
          // The day it falls on comes from where it starts. Left alone, a bill on the 31st stays on the 31st.
          const moved = !b?.starts || starts.value !== next || everyText(b.every) !== every.value;
          const begin = moved ? starts.value : b.starts;
          const record: Bill = {
            path: b?.path ?? "", name: name.value.trim(), kind: this.kind, amount: Math.abs(a), every: parseEvery(every.value)!, starts: begin,
            ends: isISO(ends.value) ? ends.value : null, weekend: weekend.value as Bill["weekend"], account: account.value, to: to?.value || null, category: category?.value ?? "",
            forJoint: joint?.checked ?? false, varies: varies.checked, active, key: b?.key ?? slug(name.value), details: b?.details ?? null,
            setAside: aside && !aside.parentElement?.hasClass("is-hidden") ? aside.value || null : null,
            renews: renews && isISO(renews.value) ? renews.value : null,
            trial: !!trial?.checked && !!renews && isISO(renews.value),
            // New, moved or started again: nothing from before today is posted.
            lastPosted: moved || (active && !b?.active) ? LedgerStore.freshStart(today) : (b?.lastPosted ?? null),
          };
          if (moved && b?.lastPosted && b.lastPosted >= today) record.lastPosted = b.lastPosted;
          if (!b) {
            if (d.bills.some((x) => x.key === record.key)) record.key = `${record.key}-${Date.now().toString(36)}`;
            await store.createNote("bills", record.name, billFm(record));
          } else {
            await store.updateNote(b.path, billFm(record), `edit ${b.name}`);
            await store.renameNote(b.path, record.name);
          }
          if (remind?.checked && planner && record.renews) await planner.addTask(renewalTask({ date: record.renews, trial: !!record.trial }, today));
          await this.plugin.postDue();
          return true;
        },
      },
      b ? { text: "Delete", ask: `Delete ${b.name}?`, act: () => store.trashNote(b.path) } : undefined,
    );
  }
}

export class GoalModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin, private goal: Goal | null) {
    super(app, goal?.name ?? "New goal");
  }
  onOpen(): void {
    const { store } = this.plugin;
    const d = store.data();
    const g = this.goal;
    const el = this.contentEl;
    const form = el.createDiv({ cls: C("form") });
    const name = textField(form, "Name", g?.name ?? "", { placeholder: "Emergency fund" });
    const target = textField(form, "Target", g && !g.months ? plainMoney(g.target) : "", { money: true, placeholder: "0.00" });
    const today = todayISO();
    const perMonth = monthlySpending(averageMonths(d.rows, today), d.rows, d.ix, d.cats);
    const months = textField(form, "Or months of spending", g?.months ? String(g.months) : "", { money: true, placeholder: "e.g. 3" });
    const hint = el.createDiv({ cls: C("muted") });
    const showHint = () => {
      const n = Number(months.value);
      hint.setText(n > 0 ? (perMonth ? `${n} × ${money(perMonth, this.plugin.settings.currency)}, what a month usually costs = ${money(Math.round(n * perMonth), this.plugin.settings.currency)}. It follows your spending.` : "Log a full month first, so there's a month of spending to go by.") : "An emergency fund is often 3 to 6 months of spending.");
    };
    months.addEventListener("input", showHint);
    showHint();
    const by = textField(form, "By (optional)", g?.by?.slice(0, 7) ?? "", { type: "month", placeholder: "YYYY-MM" });
    el.createDiv({ cls: C("field-label"), text: "Saved in" });
    const paused = g ? checkField(el, "Paused", !g.active && !g.done, "Not in the months ahead until you start it again.") : null;
    const finished = g ? checkField(el, "Finished", !!g.done, g.done ? `Since ${niceDate(g.done, today)}.` : "Kept, under Finished.") : null;
    const boxes = d.accounts.filter((a) => a.owner === "me" && (!a.closed || g?.accounts.some((n) => same(n, a.name)))).map((a) => ({ a, box: checkField(el, potLabel(a), !!g?.accounts.some((n) => same(n, a.name)), potsOf(a, d.accounts).length ? "With all its pots." : "") }));
    this.foot(
      {
        text: "Save",
        act: async () => {
          const n = Number(months.value) > 0 ? Number(months.value) : null;
          const t = n && perMonth ? Math.round(n * perMonth) : readMoney(target);
          if (t === null) return false;
          if (!name.value.trim() || t <= 0) return void new Notice("A goal needs a name and a target."), false;
          const when = by.value.trim();
          if (when && !/^\d{4}-(0[1-9]|1[0-2])$/.test(when)) return void new Notice("Write the month as YYYY-MM, like 2027-06."), false;
          const done = finished?.checked ? (g?.done ?? today) : null;
          const next: Goal = {
            path: "", name: name.value.trim(), target: t, by: when || null, accounts: boxes.filter((x) => x.box.checked).map((x) => x.a.name),
            active: done ? false : !paused?.checked, done, // Numbered once the goals have an order; until then they go by name.
            order: g?.order ?? (d.goals.some((x) => x.order != null) ? Math.max(0, ...d.goals.map((x) => x.order ?? 0)) + 1 : null), months: n,
          };
          if (!next.accounts.length) return void new Notice("Tick at least one account it's saved in."), false;
          if (!g) await store.createNote("goals", next.name, goalFm(next));
          else {
            await store.updateNote(g.path, goalFm(next), `edit ${g.name}`);
            await store.renameNote(g.path, next.name);
          }
          return true;
        },
      },
      g ? { text: "Delete", ask: `Delete the goal ${g.name}?`, act: () => store.trashNote(g.path) } : undefined,
    );
  }
}

export class PlannedModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin, private item: Planned | null, private month = "") {
    super(app, item ? "Planned cost" : "Plan a cost");
  }
  onOpen(): void {
    const { store } = this.plugin;
    const d = store.data();
    const p = this.item;
    const form = this.contentEl.createDiv({ cls: C("form") });
    const what = textField(form, "What", p?.what ?? "", { placeholder: "Car service" });
    const amount = textField(form, "About how much", p ? plainMoney(p.amount) : "", { money: true, placeholder: "0.00" });
    const when = textField(form, "Month", p?.when.slice(0, 7) ?? this.month, { type: "month", placeholder: "YYYY-MM" });
    const category = selectField(form, "Category", categoryOptions(d.cats, "spending", d.rows.map((r) => r.category)), p?.category ?? "");
    const foot = this.foot(
      {
        text: "Save",
        act: async () => {
          const a = readMoney(amount);
          if (a === null) return false;
          if (!what.value.trim()) return void new Notice("Say what it's for."), false;
          if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(when.value.trim())) return void new Notice("Pick a month (YYYY-MM)."), false;
          // A day typed in the note is kept while the month stays the same.
          const at = p && p.when.startsWith(when.value.trim()) ? p.when : when.value.trim();
          const next = { when: at, amount: Math.abs(a), what: what.value.trim(), category: category.value, done: p?.done ?? false };
          if (p) await store.changePlanned(p, next);
          else await store.addPlanned(next);
          return true;
        },
      },
      p ? { text: "Delete", act: () => store.changePlanned(p, null) } : undefined,
    );
    if (p) foot.insertBefore(button(foot, "I've paid it", { on: () => { this.close(); this.plugin.quickAdd({ amount: p.amount, what: p.what, category: p.category, planned: p }); } }), foot.lastElementChild);
  }
}

export class BudgetModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin) {
    super(app, "Budget and categories", "budget-window");
  }
  onOpen(): void {
    const { store, settings } = this.plugin;
    const d = store.data();
    const cats: Category[] = d.cats.map((c) => ({ ...c, subs: [...c.subs] }));
    // What each was called when the window opened, so a new name can be carried into entries, bills and plans.
    const was = new Map<Category, string>(cats.map((c) => [c, c.name]));
    const hasJoint = d.accounts.some((a) => a.owner === "joint");
    // How each carries over, kept by the category (not its name) so a rename takes it along.
    const carry = new Map<Category, CarryMode | null>(cats.map((c) => [c, d.carry.find((r) => same(r.category, c.name))?.mode ?? null]));
    const need = new Map<Category, NeedKind | null>(cats.map((c) => [c, d.needs.find((r) => same(r.category, c.name))?.is ?? null]));
    const el = this.contentEl;
    el.createDiv({ cls: C("muted"), text: "What each category may take a month, bills included. Leave it empty for no budget. A change counts from this month: earlier months keep what they had." });
    const total = el.createDiv({ cls: C("card-title") });
    const list = el.createDiv({ cls: C("list") });
    const sum = () => {
      const s = (k: "mine" | "joint") => cats.reduce((t, c) => t + (c.kind === "spending" ? (c[k] ?? 0) : 0), 0);
      total.setText(`${money(s("mine"), settings.currency)} a month${hasJoint ? ` · joint ${money(s("joint"), settings.currency)}` : ""}`);
    };
    const draw = () => {
      list.empty();
      for (const c of cats) {
        const row = list.createDiv({ cls: C("budget-row") });
        const name = textField(row, "Category", c.name);
        name.addEventListener("change", () => (c.name = name.value.trim()));
        const kind = selectField(row, "Kind", [["spending", "Spending"], ["income", "Income"]], c.kind);
        kind.addEventListener("change", () => {
          c.kind = kind.value as Kind;
          draw();
        });
        if (c.kind === "spending") {
          for (const k of hasJoint ? (["mine", "joint"] as const) : (["mine"] as const)) {
            const i = textField(row, k === "mine" ? "Mine" : "Joint", c[k] === null ? "" : plainMoney(c[k]), { money: true, placeholder: "–" });
            i.addEventListener("input", () => {
              c[k] = toPence(i.value);
              i.toggleClass("is-wrong", !!i.value.trim() && c[k] === null);
              sum();
            });
          }
          const co = selectField(row, "Carries over", [["", "No"], ...(Object.entries(CARRY_WORDS) as [CarryMode, string][])], carry.get(c) ?? "");
          co.parentElement?.addClass(C("budget-carry"));
          row.addClass("has-carry");
          co.addEventListener("change", () => carry.set(c, (co.value || null) as CarryMode | null));
          const nw = selectField(row, "Need or want", [["", "Not sorted"], ["need", "Need"], ["want", "Want"]], need.get(c) ?? "");
          nw.parentElement?.addClass(C("budget-need"));
          nw.addEventListener("change", () => need.set(c, (nw.value || null) as NeedKind | null));
        }
        const subs = textField(row, "Subcategories, with commas", c.subs.join(", "), { cls: C("budget-subs") });
        subs.addEventListener("change", () => (c.subs = subs.value.split(",").map((s) => s.trim()).filter(Boolean)));
        iconButton(row, "trash-2", `Remove ${c.name}`, () => {
          cats.splice(cats.indexOf(c), 1);
          draw();
        }, C("budget-del"));
      }
      sum();
    };
    draw();
    button(el, "Add a category", { icon: "plus", on: () => {
      cats.push({ name: "", kind: "spending", mine: null, joint: null, subs: [] });
      draw();
      list.lastElementChild?.querySelector("input")?.focus();
    } });
    this.foot({
      text: "Save",
      act: async () => {
        // Keyboard users can press Enter with a field still being typed in.
        (activeDocument.activeElement as HTMLElement | null)?.blur?.();
        if (list.querySelector(".is-wrong")) return void new Notice("One of the budgets isn't an amount."), false;
        const named = cats.filter((c) => c.name);
        const twice = named.find((c, i) => named.findIndex((x) => same(x.name, c.name)) !== i);
        if (twice) return void new Notice(`${twice.name} is there twice.`), false;
        const renames = named.filter((c) => was.has(c) && !same(was.get(c)!, c.name) && !named.some((x) => same(x.name, was.get(c)!))).map((c): [string, string] => [was.get(c)!, c.name]);
        const carried = [...carry].filter(([c]) => was.has(c) || c.name).map(([c, mode]) => ({ category: c.name || (was.get(c) ?? ""), was: was.get(c), mode: named.includes(c) && c.kind === "spending" ? mode : null }));
        const needs = [...need].filter(([c]) => was.has(c) || c.name).map(([c, is]) => ({ category: c.name || (was.get(c) ?? ""), was: was.get(c), is: named.includes(c) && c.kind === "spending" ? is : null }));
        await store.saveBudget(named, "edit the budget", renames, carried, needs);
        const n = await store.renameCategories(renames);
        if (n) new Notice(`The new name is in ${n} entr${n === 1 ? "y, bill or plan" : "ies, bills and plans"} too.`);
        return true;
      },
    });
  }
}

/** First set-up: every account waiting for a balance, on one page. */
export class SetupModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin) {
    super(app, "Set up your accounts", "setup-window");
  }
  onOpen(): void {
    const { store } = this.plugin;
    const el = this.contentEl;
    const today = todayISO();
    el.createDiv({ cls: C("muted"), text: "Type what each one holds today. Leave any you'd rather do later. Remove the ones you no longer have." });
    const rows: { a: Account; amount: HTMLInputElement; owner: HTMLSelectElement; el: HTMLElement }[] = [];
    for (const a of store.data().accounts.filter((x) => !isSetUp(x) && !x.closed)) {
      const row = el.createDiv({ cls: C("setup-row") });
      const split = potsOf(a, store.data().accounts).length > 0;
      row.createDiv({ cls: C("card-title"), text: potLabel(a) });
      const amount = textField(row, isDebt(a.group) ? "Owed today" : split ? "Today, with its pots" : a.typed ? "Worth today" : "Balance today", "", { money: true, placeholder: "0.00" });
      const owner = selectField(row, "Whose", OWNERS.map((o) => [o, OWNER_LABEL[o]]), a.owner);
      const item = { a, amount, owner, el: row };
      if (!split) iconButton(row, "trash-2", `Remove ${a.name}`, () => void sure(this.app, `Remove ${a.name}?`).then(async (yes) => {
        if (!yes) return;
        await store.trashNote(a.path);
        rows.splice(rows.indexOf(item), 1);
        row.remove();
      }));
      rows.push(item);
    }
    if (!rows.length) el.createDiv({ text: "Every account is set up." });
    const save = async (): Promise<boolean> => {
      for (const r of rows) if (readMoney(r.amount, "an amount", true) === null && r.amount.value.trim()) return false;
      // Pots first: an account's figure is typed with its pots in it, so they come off.
      for (const r of [...rows].sort((x, y) => Number(!!y.a.potOf) - Number(!!x.a.potOf))) {
        const v = toPence(r.amount.value);
        const owner = r.owner.value as Owner;
        if (v === null && owner === r.a.owner) continue;
        const signed = v === null ? null : isDebt(r.a.group) ? -v : v;
        const { accounts, rows: entries } = store.data();
        const start = signed === null ? null : startOf(r.a, signed - inPots(r.a, accounts, entries, today), entries, today);
        const next: Account = { ...r.a, owner, ...(start === null ? {} : r.a.typed ? { values: [{ date: today, amount: start }] } : { opening: start, openingDate: today }) };
        await store.updateNote(r.a.path, accountFm(next), "setting up accounts");
      }
      return true;
    };
    const foot = this.foot({ text: "Save", act: save });
    foot.prepend(button(foot, "Add another account", {
      icon: "plus",
      on: () => void this.run(async () => {
        if (!(await save())) return false;
        new AccountModal(this.app, this.plugin, null).open();
        return true;
      }),
    }));
  }
}

