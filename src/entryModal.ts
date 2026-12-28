// Quick add, and changing an entry. Adding asks for the amount first; a name typed before brings back
// its category, account and whom it was for.

import { ReportsModal } from "./reportsModal";
import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { ADJUSTMENT, TRANSFER, findAccount } from "./ledger";
import { Entry, Kind, Planned, Row, mainOf, same, subOf } from "./table";
import { Payee, exact, favourites, suggest } from "./payees";
import { money, plainMoney, toPence } from "./money";
import { CHECK_NOTE, RHYTHMS, everyLabel, history, parseEvery, postingId, repeatOf } from "./bills";
import { billFm } from "./records";
import { addDays, isISO, niceDate, todayISO } from "./dates";
import { asNumber } from "./money";
import { newId, safeName } from "./store";
import { isToSort, usualAccount, withoutSort } from "./sealed";
import type { Attach } from "./receipts";
import { ReceiptBox } from "./receiptUi";
import { MoreItem } from "./bar";
import { C, LedgerModal, accountOptions, button, categoryOptions, checkField, chip, iconButton, readMoney, segments, selectField, textField } from "./ui";
import { Part, leftOver, partsOf, splitBase, splitEntries } from "./split";
import { recentTags, tagsIn, withTag } from "./tags";

type Mode = "out" | "in" | "move";
export interface Prefill {
  amount?: number;
  what?: string;
  category?: string;
  account?: string;
  /** Start on Moved, with the account it goes to if that's known. */
  move?: boolean;
  to?: string;
  date?: string;
  note?: string;
  /** A move added while locked, being finished: kept under the ID it was given then. */
  waiting?: string;
  /** Receipts already saved, for an entry that's to have them. */
  receipts?: string[];
  /** Receipts picked in another window, not saved yet. */
  files?: Attach[];
  /** A planned cost this pays for: ticked off when it's saved. */
  planned?: Planned;
  /** Start on Spent or Received. */
  mode?: "out" | "in";
  forJoint?: boolean;
}

const NEW = "\u0000new";
/**
 * Offers "New category…" at the end of a category list. Typed with a slash ("Food / Takeaway"), it's a
 * subcategory, and its main category is made too if there isn't one. Saved to the budget straight away.
 */
function newCategory(plugin: BrewinLedgerPlugin, select: HTMLSelectElement, kind: Kind, picked?: () => void): void {
  select.createEl("option", { value: NEW, text: "＋ New category…" });
  let was = select.value;
  select.addEventListener("change", () => {
    if (select.value !== NEW) return void (was = select.value);
    select.value = was;
    const holder = select.closest("label")!;
    if (holder.nextElementSibling?.hasClass(C("new-cat"))) return;
    const box = createDiv({ cls: [C("inline"), C("new-cat")] });
    holder.after(box);
    const name = textField(box, "New category", "", { placeholder: "Pets, or Food / Takeaway" });
    const close = () => box.remove();
    const add = async () => {
      const typed = name.value.trim().replace(/\s*\/\s*/g, " / ");
      if (!typed) return name.focus();
      const cats = plugin.store.data().cats.map((c) => ({ ...c, subs: [...c.subs] }));
      const main = mainOf(typed);
      const sub = subOf(typed);
      let c = cats.find((x) => same(x.name, main));
      if (!c) cats.push((c = { name: main, kind, mine: null, joint: null, subs: [] }));
      if (sub && !c.subs.some((s) => same(s, sub))) c.subs.push(sub);
      const value = sub ? `${c.name} / ${c.subs.find((s) => same(s, sub))}` : c.name;
      try {
        if (JSON.stringify(cats) !== JSON.stringify(plugin.store.data().cats)) await plugin.store.saveBudget(cats, `add ${value}`);
      } catch (e) {
        return void new Notice((e as Error).message);
      }
      for (const s of Array.from(select.ownerDocument.querySelectorAll<HTMLSelectElement>(`.${C("entry-window")} select`))) {
        if (!Array.from(s.options).some((o) => o.value === NEW) || Array.from(s.options).some((o) => o.value === value)) continue;
        s.insertBefore(createEl("option", { value, text: value }), s.querySelector(`option[value="${NEW}"]`));
      }
      select.value = was = value;
      picked?.();
      select.dispatchEvent(new Event("change"));
      close();
    };
    name.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      void add();
    });
    button(box, "Add", { on: () => void add() });
    iconButton(box, "x", "Cancel", close);
    window.setTimeout(() => name.focus(), 30);
  });
}

export class EntryModal extends LedgerModal {
  /** Asked once already about changing an agreed statement. */
  private pastAgreed = false;
  private mode: Mode = "out";
  /** The parts of a split purchase, as typed; null when it isn't split. */
  private split: { category: string; amount: string }[] | null = null;
  private parts: Row[] = [];
  private files: ReceiptBox;
  /** What the window says now, for naming its receipts. */
  private said: () => Pick<Entry, "date" | "what" | "amount"> = () => ({ date: todayISO(), what: "", amount: 0 });

  constructor(app: App, private plugin: BrewinLedgerPlugin, private row: Row | null, private pre: Prefill = {}) {
    super(app, row ? "Edit entry" : "Add to the ledger", "entry-window");
    if (pre.move) this.mode = "move";
    else if (pre.mode) this.mode = pre.mode;
    if (row) this.mode = row.to ? "move" : row.amount > 0 ? "in" : "out";
    if (row && splitBase(row.id)) {
      this.parts = partsOf(row, plugin.store.data().rows);
      this.split = this.parts.map((p) => ({ category: p.category, amount: plainMoney(Math.abs(p.amount)) }));
    }
    this.files = new ReceiptBox(plugin, this.contentEl, () => this.said(), row?.receipts ?? pre.receipts, pre.files);
  }
  onClose(): void {
    super.onClose();
    this.files.close();
  }

  onOpen(): void {
    this.draw();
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
    amount.value = keep?.amount ?? (this.parts.length > 1 ? plainMoney(this.parts.reduce((s, p) => s - p.amount, 0)) : r ? plainMoney(Math.abs(r.amount)) : this.pre.amount ? plainMoney(this.pre.amount) : "");
    if (r && !r.to && r.amount === 0) amount.value = "0.00";

    // Bought often for the same amount: one tap logs it, today, with what it had last time.
    const usualOnes = !r && this.mode === "out" && !this.pre.waiting && !this.pre.planned ? favourites(d.rows, d.payees, today) : [];
    if (usualOnes.length) {
      const fav = el.createDiv({ cls: [C("chips"), C("favourites")] });
      fav.setAttr("aria-label", "Bought often: one tap logs it");
      for (const f of usualOnes) chip(fav, `${f.what} · ${money(-f.amount, settings.currency)}`, false, () => void this.run(async () => {
        const e: Entry = { date: today, amount: f.amount, what: f.what, category: f.category, account: f.account, to: null, for: f.joint ? "joint" : "", note: "", id: newId() };
        await store.add(e);
        new Notice(`${f.what}: ${money(-f.amount, settings.currency)}. Undo is in the Ledger.`);
        return true;
      }));
    }
    const what = textField(el, move ? "What for (optional)" : this.mode === "in" ? "From" : "What", keep?.what ?? r?.what ?? this.pre.what ?? "", { placeholder: move ? "Savings, cash out…" : "Shop, person, thing…" });
    const ideas = el.createDiv({ cls: C("chips") });

    const grid = el.createDiv({ cls: C("form") });
    const usual = usualAccount(d.rows, d.ix, d.accounts);
    // Money is moved to a card, hardly ever from one.
    const bank = move && findAccount(d.ix, usual)?.group === "Credit card" ? d.accounts.find((a) => a.owner === "me" && a.spendable && !a.closed && a.group !== "Credit card") : null;
    const start = this.pre.account ?? bank?.name ?? usual;
    const account = selectField(grid, move ? "From" : "Account", accountOptions(d.accounts, r?.account), r?.account ?? start);
    const to = move ? selectField(grid, "To", [["", "Pick an account"], ...accountOptions(d.accounts, r?.to ?? "")], r?.to ?? this.pre.to ?? "") : null;
    const used = [...new Set(d.rows.map((x) => x.category))];
    const kind = this.mode === "in" ? "income" : "spending";
    // Money in can also be a refund, so both kinds are offered, the likelier first.
    const cats = this.mode === "in" ? [...categoryOptions(d.cats, "income", used), ...categoryOptions(d.cats, "spending", used).slice(1).map(([v, t]): [string, string] => [v, `Refund: ${t}`])] : categoryOptions(d.cats, kind, used);
    if (r && same(r.category, ADJUSTMENT)) cats.push([ADJUSTMENT, ADJUSTMENT]);
    const category = move ? null : selectField(grid, "Category", cats, r?.category ?? this.pre.category ?? (this.mode === "in" ? (cats[1]?.[0] ?? "") : ""));
    if (category) newCategory(this.plugin, category, kind);
    const date = textField(grid, "Date", keep?.date ?? r?.date ?? this.pre.date ?? today, { type: "date" });
    // Split across categories: money out only, and not a bill's posting.
    const canSplit = this.mode === "out" && !!category && !r?.id.startsWith("bill-");
    if (!canSplit) this.split = null;
    const splitBox = el.createDiv({ cls: [C("card"), C("split")] });
    const drawSplit = () => {
      splitBox.empty();
      splitBox.toggleClass("is-hidden", !canSplit);
      category?.parentElement!.toggleClass("is-hidden", !!this.split);
      splitBox.toggleClass("is-closed", !this.split);
      if (!canSplit) return;
      if (!this.split) {
        button(splitBox, "Split between categories", { icon: "split", cls: C("link"), on: () => {
          this.split = [{ category: category.value, amount: amount.value }, { category: "", amount: "" }];
          drawSplit();
        } });
        return;
      }
      const lines = this.split;
      const left = splitBox.createDiv({ cls: C("card-title") });
      left.setAttr("aria-live", "polite");
      const sum = () => {
        const total = toPence(amount.value) ?? 0;
        const l = leftOver(Math.abs(total), lines.map((x) => toPence(x.amount)));
        left.setText(l === 0 ? "✓ Split in full" : l > 0 ? `${money(l, settings.currency)} still to give a category` : `${money(-l, settings.currency)} more than the total`);
        left.toggleClass("is-over", l < 0);
      };
      lines.forEach((line, i) => {
        const row = splitBox.createDiv({ cls: C("split-row") });
        const c = selectField(row, `Part ${i + 1}`, cats, line.category);
        newCategory(this.plugin, c, "spending", () => (line.category = c.value));
        c.addEventListener("change", () => (line.category = c.value));
        const a = textField(row, "Amount", line.amount, { money: true, placeholder: "0.00" });
        a.addEventListener("input", () => {
          line.amount = a.value;
          sum();
        });
        iconButton(row, "x", `Remove part ${i + 1}`, () => {
          lines.splice(i, 1);
          if (lines.length < 2) {
            if (lines[0]?.category) category.value = lines[0].category;
            this.split = null;
          }
          drawSplit();
        });
      });
      const acts = splitBox.createDiv({ cls: C("row") });
      button(acts, "Add a part", { icon: "plus", on: () => {
        const l = leftOver(Math.abs(toPence(amount.value) ?? 0), lines.map((x) => toPence(x.amount)));
        lines.push({ category: "", amount: l > 0 ? plainMoney(l) : "" });
        drawSplit();
      } });
      sum();
      amount.addEventListener("input", sum);
    };
    drawSplit();
    if (!r) {
      const when = grid.createDiv({ cls: [C("chips"), C("when")] });
      for (const [t, v] of [["Today", today], ["Yesterday", addDays(today, -1)]]) chip(when, t, date.value === v, () => {
        date.value = v;
        for (const c of Array.from(when.children)) c.toggleClass("is-on", c.textContent === t);
      });
    }

    // For the joint account: only when there is one, and only from your own money.
    const hasJoint = d.accounts.some((a) => a.owner === "joint" && !a.closed);
    const joint = !move && hasJoint ? checkField(el, "For joint", r ? r.for.startsWith("joint") : !!this.pre.forJoint, "Bought with your money; the joint account pays you back.") : null;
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

    this.said = () => ({ date: isISO(date.value) ? date.value : today, what: what.value.trim() || (to?.value ? `To ${to.value}` : ""), amount: toPence(amount.value) ?? 0 });
    this.files.draw(el);
    const note = textField(el, "Note (optional)", r?.note === CHECK_NOTE ? "" : withoutSort(r?.note ?? this.pre.note ?? ""), { placeholder: "#tag for a trip or a project" });
    const tagIdeas = recentTags(d.rows, addDays(today, -120));
    if (tagIdeas.length) {
      const tags = el.createDiv({ cls: C("chips") });
      tags.setAttr("aria-label", "Tags");
      const drawTags = () => {
        tags.empty();
        for (const t of tagIdeas) {
          const on = tagsIn(note.value).some((x) => same(x, t));
          chip(tags, `#${t}`, on, () => {
            note.value = withTag(note.value, t, !on);
            drawTags();
          });
        }
      };
      note.addEventListener("input", drawTags);
      drawTags();
    }
    // Anything logged by hand can be made to post itself from then on.
    const repeat = r || this.pre.waiting || this.pre.planned ? null : selectField(el, "Repeat", [["", "Doesn't repeat"], ...RHYTHMS.map((e): [string, string] => [e, everyLabel(parseEvery(e)!)])], "");
    const repeatHint = el.createDiv({ cls: [C("muted"), "is-hidden"], text: settings.postBills ? "The next ones post themselves on their day. Change or stop it on the Bills tab." : "Posting is turned off in the settings, so the next ones won't appear until you turn it on." });
    repeat?.addEventListener("change", () => repeatHint.toggleClass("is-hidden", !repeat.value));

    // A bill whose price has changed: carry the new amount forward?
    const bill = r ? d.bills.find((b) => r.id.startsWith(`bill-${b.key}-`) && history(b, [r]).length) : undefined;
    const carry = bill && !bill.varies ? checkField(el, "Use this amount from now on", false, `Changes ${bill.name} itself as well.`) : null;
    if (r?.note === CHECK_NOTE) el.createDiv({ cls: C("callout"), text: "This one varies. Check the amount, then save." });
    if (r && isToSort(r.note)) el.createDiv({ cls: C("callout"), text: "Added while locked. Check the account and category, then save." });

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
      await this.files.ready();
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
        id: r?.id || this.pre.waiting || newId(),
        receipts: this.files.kept,
      };
      // In a statement that's been agreed, anything that changes what it adds up to asks first.
      const moved = !r || r.date !== e.date || r.amount !== e.amount || !same(r.account, e.account) || !same(r.to ?? "", e.to ?? "") || !!this.split !== this.parts.length > 1;
      const hit = moved ? ((r && store.agreedFor(r)) || store.agreedFor(e)) : null;
      if (hit && !this.pastAgreed) {
        this.pastAgreed = true;
        throw new Error(`That's in the ${hit.account} statement you agreed, to ${niceDate(hit.date)}: it wouldn't add up any more. Press Save again to change it anyway.`);
      }
      if (this.split) {
        const parts = this.split.map((x) => ({ category: x.category, amount: toPence(x.amount) }));
        if (parts.some((x) => x.amount === null || x.amount <= 0)) return void new Notice("Give each part an amount above zero."), false;
        const l = leftOver(Math.abs(e.amount), parts.map((x) => x.amount));
        if (l) return void new Notice(l > 0 ? `${money(l, settings.currency)} isn't in a part yet.` : `The parts come to ${money(-l, settings.currency)} more than the total.`), false;
        if (repeat?.value) return void new Notice("A split purchase can't repeat. Save it without, or as one category."), false;
        const base = splitBase(r?.id ?? "") ?? r?.id ?? newId();
        await store.saveSplit(this.parts.length ? this.parts : r ? [r] : [], splitEntries(e, base, parts as Part[]), this.files.fresh);
        if (!r) new Notice(`${e.what}: ${money(Math.abs(e.amount), settings.currency)}, split ${parts.length} ways`);
        return true;
      }
      if (this.parts.length > 1 && r) {
        // Back to one category: the first part takes the whole amount, the others go.
        await store.saveSplit(this.parts, [{ ...e, id: splitBase(r.id)! }], this.files.fresh);
        return true;
      }
      if (r) {
        await store.change(r, e, this.files.fresh);
        if (carry?.checked && bill) await store.updateNote(bill.path, { amount: asNumber(Math.abs(e.amount)) }, `edit ${e.what}`);
        return true;
      }
      const every = repeat ? parseEvery(repeat.value) : null;
      if (every) {
        if (e.date > today && this.files.any) return void new Notice("It only posts on its day, so there's no entry yet to keep the receipt with. Add the receipt then."), false;
        const b = repeatOf(e, every, today, d.bills.map((x) => x.key));
        if (d.bills.some((x) => same(x.name, safeName(b.name)))) return void new Notice(`${b.name} already repeats. Change it on the Bills tab, or call this something else.`), false;
        await store.createNote("bills", b.name, billFm(b));
        // Dated ahead, it's the first of them: posted when the day comes, not now.
        if (e.date > today) {
          this.pre = {};
          new Notice(`${e.what}: ${everyLabel(every).toLowerCase()}, from ${niceDate(e.date)}.`);
          return true;
        }
        e.id = postingId(b, e.date);
      }
      await store.add(e, this.files.fresh);
      if (this.pre.waiting) await store.takeSealed();
      if (this.pre.planned) await store.changePlanned(this.pre.planned, { ...this.pre.planned, done: true });
      this.pre = {};
      new Notice(`${e.what}: ${money(Math.abs(e.amount), settings.currency)}${e.date === today ? "" : `, ${niceDate(e.date)}`}${every ? `. Repeats: ${everyLabel(every).toLowerCase()}` : ""}`);
      return true;
    };
    const waiting = this.pre.waiting;
    let sure = false;
    const again = r && !r.id.startsWith("bill-") && !same(r.category, ADJUSTMENT) && r.for !== "settle" ? r : null;
    const others: MoreItem[] = again ? [{ title: "Log again", icon: "copy-plus", run: () => {
      this.close();
      new EntryModal(this.app, this.plugin, null, { amount: this.parts.length > 1 ? undefined : Math.abs(again.amount), what: again.what, category: this.parts.length > 1 ? undefined : again.category, account: again.account, to: again.to ?? undefined, move: !!again.to, note: again.note && !isToSort(again.note) && again.note !== CHECK_NOTE ? again.note : undefined, mode: again.amount > 0 && !again.to ? "in" : "out", forJoint: again.for.startsWith("joint") }).open();
    } }] : [];
    if (again && again.what.trim() && !again.to) others.push({ title: `${again.what} over time`, icon: "trending-up", run: () => {
      this.close();
      new ReportsModal(this.app, this.plugin, "trends", { kind: "payee", name: again.what.trim() }).open();
    } });
    const foot = this.foot({ text: "Save", act: save }, r && this.parts.length > 1 ? { text: "Delete", ask: `Delete all ${this.parts.length} parts of ${r.what}?`, act: () => store.saveSplit(this.parts, []) } : r ? { text: "Delete", act: async () => {
      const hit = store.agreedFor(r);
      if (hit && !this.pastAgreed) {
        this.pastAgreed = true;
        throw new Error(`That's in the ${hit.account} statement you agreed, to ${niceDate(hit.date)}. Press Delete again to delete it anyway.`);
      }
      await store.remove(r);
    } } : waiting ? { text: "Delete", act: async () => {
      if (!sure) {
        sure = true;
        throw new Error("This can't be undone. Press Delete again to throw it away.");
      }
      await store.dropMove(waiting);
    } } : undefined, others);
    if (!r && !waiting) {
      const more = button(foot, "Save and add another", {
        on: () => void this.run(async () => {
          if (await save()) {
            this.files.clear();
            this.draw({ amount: "", what: "", date: date.value });
          }
          return false;
        }),
      });
      foot.prepend(more);
    }
    window.setTimeout(() => amount.focus(), 50);
  }
}
