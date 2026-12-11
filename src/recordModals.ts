// The windows for what stays: accounts, bills, goals, planned costs, the budget, and first set-up.

import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { Account, GROUPS, OWNERS, OWNER_LABEL, Owner, balance, isSetUp, startOf } from "./ledger";
import { BILL_KIND_LABEL, RHYTHMS, Bill, BillKind, everyLabel, everyText, history, nextDate, parseEvery, slug } from "./bills";
import { Goal } from "./goals";
import { accountFm, billFm, goalFm } from "./records";
import { Category, Kind, Planned, same } from "./table";
import { money, plainMoney, toPence } from "./money";
import { isISO, niceDate, todayISO } from "./dates";
import { LedgerStore } from "./store";
import { EntryModal } from "./entryModal";
import { C, LedgerModal, accountOptions, button, categoryOptions, checkField, iconButton, readMoney, segments, selectField, textField } from "./ui";

/** What you owe on a card is typed as a plain figure and kept as a minus. */
const isCard = (group: string): boolean => group === "Credit card";

export class AccountModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin, private account: Account | null) {
    super(app, account?.name ?? "New account");
  }

  onOpen(): void {
    const { store, settings } = this.plugin;
    const a = this.account;
    const el = this.contentEl;
    const today = todayISO();
    const ready = !!a && isSetUp(a);
    const now = a ? balance(a, store.data().rows, today) : null;

    if (a && ready && now !== null) {
      el.createDiv({ cls: C("hero-figure"), text: money(now, settings.currency) });
      const box = el.createDiv({ cls: C("card") });
      const sign = isCard(a.group) ? -1 : 1;
      box.createDiv({ cls: C("card-title"), text: a.typed ? "What's it worth now?" : "Does this match the bank?" });
      box.createDiv({ cls: C("muted"), text: a.typed ? `Last typed ${niceDate(a.values[a.values.length - 1].date)}.` : `${a.checked ? `Last checked ${niceDate(a.checked)}. ` : ""}Any difference is added as an Adjustment, so you can see it.` });
      const line = box.createDiv({ cls: C("inline") });
      const actual = textField(line, isCard(a.group) ? "Owed on the card today" : "Balance today", "", { money: true, placeholder: plainMoney(now * sign) });
      button(line, a.typed ? "Update" : "Check", {
        on: () => void this.run(async () => {
          const v = readMoney(actual);
          if (v === null) return false;
          if (a.typed) await store.updateNote(a.path, { values: [...a.values.filter((x) => x.date !== today), { date: today, amount: startOf(a, v, store.data().rows, today) }].map((x) => `${x.date} ${plainMoney(x.amount)}`) }, `the value of ${a.name}`);
          else {
            const diff = await store.check(a, v * sign);
            new Notice(diff ? `${money(Math.abs(diff), settings.currency)} ${diff > 0 ? "more" : "less"} than the entries say. Added as an Adjustment.` : "It matches.");
          }
          return true;
        }),
      });
    }

    if (a && !a.closed && store.data().accounts.filter((x) => !x.closed).length > 1) button(el.createDiv({ cls: C("chips") }), "Move money", { icon: "arrow-right-left", on: () => {
      this.close();
      new EntryModal(this.app, this.plugin, null, { move: true, account: a.name }).open();
    } });

    const form = el.createDiv({ cls: C("form") });
    const name = textField(form, "Name", a?.name ?? "");
    const bank = textField(form, "Bank (optional)", a?.bank ?? "");
    const group = selectField(form, "Group", GROUPS.map((g) => [g, g]), a?.group ?? "Current");
    const owner = selectField(form, "Whose", OWNERS.map((o) => [o, OWNER_LABEL[o]]), a?.owner ?? "me");
    const typed = selectField(form, "Balance", [["entries", "From entries"], ["typed", "Typed in"]], a?.typed ? "typed" : "entries");
    const rate = textField(form, "Interest, % a year", a?.rate ? String(a.rate) : "", { money: true });
    const opening = textField(form, "", a?.opening === null || a?.opening === undefined ? "" : plainMoney(isCard(a.group) ? -a.opening : a.opening), { money: true });
    const openLabel = opening.parentElement!.querySelector("span")!;
    const openingDate = textField(form, "On", a?.openingDate ?? today, { type: "date" });
    const spendable = checkField(el, "Everyday money", a ? a.spendable : true, "Counts in the balance on the Ahead tab. Leave off for savings.");
    const closed = a ? checkField(el, "Closed", a.closed, "Kept for its history, but not offered for new entries.") : null;
    const sync = () => {
      openLabel.textContent = typed.value === "typed" ? "Worth now" : isCard(group.value) ? "Owed when you started" : "Balance when you started";
      // A typed account that's going already is updated in the box above.
      for (const i of [opening, openingDate]) i.parentElement!.toggleClass("is-hidden", typed.value === "typed" && ready && !!a?.typed);
    };
    group.addEventListener("change", () => {
      if (!a) spendable.checked = ["Current", "Credit card"].includes(group.value);
      sync();
    });
    typed.addEventListener("change", sync);
    sync();

    this.foot(
      {
        text: "Save",
        act: async () => {
          if (!name.value.trim()) return void new Notice("Give it a name."), false;
          const isTyped = typed.value === "typed";
          const o = readMoney(opening, "an amount", true);
          if (o === null && opening.value.trim()) return false;
          const signed = o === null ? null : isCard(group.value) && !isTyped ? -o : o;
          const date = isISO(openingDate.value) ? openingDate.value : today;
          const next: Account = {
            path: a?.path ?? "", name: name.value.trim(), bank: bank.value.trim(), group: group.value, owner: owner.value as Owner,
            typed: isTyped, values: isTyped ? (a?.typed && a.values.length ? a.values : signed === null ? [] : [{ date, amount: signed }]) : [],
            opening: isTyped ? null : signed, openingDate: isTyped || signed === null ? null : date,
            rate: Number(rate.value.replace("%", "")) || 0, spendable: spendable.checked, closed: closed?.checked ?? false, checked: a?.checked ?? null,
          };
          if (!a) await store.createNote("accounts", next.name, accountFm(next));
          else {
            await store.updateNote(a.path, { ...accountFm(next), closed: next.closed || null }, `edit ${a.name}`);
            await store.renameNote(a.path, next.name);
          }
          return true;
        },
      },
      a && !store.data().rows.some((r) => same(r.account, a.name) || (r.to && same(r.to, a.name))) ? { text: "Delete", act: () => store.trashNote(a.path) } : undefined,
    );
  }
}

export class BillModal extends LedgerModal {
  private kind: BillKind;
  constructor(app: App, private plugin: BrewinLedgerPlugin, private bill: Bill | null, kind: BillKind = "bill") {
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
    const account = selectField(form, this.kind === "income" ? "Into" : "From", accountOptions(d.accounts, b?.account), b?.account || (accountOptions(d.accounts)[0]?.[0] ?? ""));
    const to = this.kind === "transfer" ? selectField(form, "To", [["", "Pick an account"], ...accountOptions(d.accounts, b?.to ?? "")], b?.to ?? "") : null;
    const category = this.kind === "transfer" ? null : selectField(form, "Category", categoryOptions(d.cats, this.kind === "income" ? "income" : "spending", d.rows.map((r) => r.category)), b?.kind === this.kind ? b.category : "");
    const weekend = selectField(form, "If on a weekend", [["", "No change"], ["before", "Friday before"], ["after", "Monday after"]], b?.weekend ?? "");
    const ends = textField(form, "Ends (optional)", b?.ends ?? "", { type: "date" });
    const varies = checkField(el, "The amount varies", b?.varies ?? false, "Each posting asks you to check it.");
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
          await this.plugin.postDue();
          return true;
        },
      },
      b ? { text: "Delete", act: () => store.trashNote(b.path) } : undefined,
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
    const target = textField(form, "Target", g ? plainMoney(g.target) : "", { money: true, placeholder: "0.00" });
    const by = textField(form, "By (optional)", g?.by?.slice(0, 7) ?? "", { type: "month", placeholder: "YYYY-MM" });
    el.createDiv({ cls: C("field-label"), text: "Saved in" });
    const boxes = d.accounts.filter((a) => a.owner === "me" && (!a.closed || g?.accounts.some((n) => same(n, a.name)))).map((a) => ({ a, box: checkField(el, a.name, !!g?.accounts.some((n) => same(n, a.name))) }));
    this.foot(
      {
        text: "Save",
        act: async () => {
          const t = readMoney(target);
          if (t === null) return false;
          if (!name.value.trim() || t <= 0) return void new Notice("A goal needs a name and a target."), false;
          const when = by.value.trim();
          if (when && !/^\d{4}-(0[1-9]|1[0-2])$/.test(when)) return void new Notice("Write the month as YYYY-MM, like 2027-06."), false;
          const next: Goal = { path: "", name: name.value.trim(), target: t, by: when || null, accounts: boxes.filter((x) => x.box.checked).map((x) => x.a.name), active: g?.active ?? true };
          if (!next.accounts.length) return void new Notice("Tick at least one account it's saved in."), false;
          if (!g) await store.createNote("goals", next.name, goalFm(next));
          else {
            await store.updateNote(g.path, goalFm(next), `edit ${g.name}`);
            await store.renameNote(g.path, next.name);
          }
          return true;
        },
      },
      g ? { text: "Delete", act: () => store.trashNote(g.path) } : undefined,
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
    const hasJoint = d.accounts.some((a) => a.owner === "joint");
    const el = this.contentEl;
    el.createDiv({ cls: C("muted"), text: "What each category may take a month, bills included. Leave it empty for no budget." });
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
        await store.saveBudget(named);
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
      row.createDiv({ cls: C("card-title"), text: a.name });
      const amount = textField(row, isCard(a.group) ? "Owed today" : a.typed ? "Worth today" : "Balance today", "", { money: true, placeholder: "0.00" });
      const owner = selectField(row, "Whose", OWNERS.map((o) => [o, OWNER_LABEL[o]]), a.owner);
      const item = { a, amount, owner, el: row };
      iconButton(row, "trash-2", `Remove ${a.name}`, () => void store.trashNote(a.path).then(() => {
        rows.splice(rows.indexOf(item), 1);
        row.remove();
      }));
      rows.push(item);
    }
    if (!rows.length) el.createDiv({ text: "Every account is set up." });
    this.foot({
      text: "Save",
      act: async () => {
        for (const r of rows) if (readMoney(r.amount, "an amount", true) === null && r.amount.value.trim()) return false;
        for (const r of rows) {
          const v = toPence(r.amount.value);
          const owner = r.owner.value as Owner;
          if (v === null && owner === r.a.owner) continue;
          const signed = v === null ? null : isCard(r.a.group) ? -v : v;
          const start = signed === null ? null : startOf(r.a, signed, store.data().rows, today);
          const next: Account = { ...r.a, owner, ...(start === null ? {} : r.a.typed ? { values: [{ date: today, amount: start }] } : { opening: start, openingDate: today }) };
          await store.updateNote(r.a.path, accountFm(next), "setting up accounts");
        }
        return true;
      },
    });
  }
}

