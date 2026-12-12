// Ticking entries off against a statement. When the ticked ones bring the opening balance to the
// statement's closing one, the statement can be agreed.

import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { Account, PERSON, isSetUp } from "./ledger";
import { lastAgreed, openingFor, statementLines, statementStart } from "./reconcile";
import { addMonths, isISO, monthEnd, monthOf, niceDate, todayISO } from "./dates";
import { money, plainMoney, toPence } from "./money";
import { isDebt } from "./loan";
import { C, LedgerModal, readMoney, selectField, textField } from "./ui";

/** Accounts a bank sends statements for. */
export const reconcilable = (a: Account): boolean => !a.typed && !a.potOf && !a.closed && a.group !== PERSON && isSetUp(a);

export class ReconcileModal extends LedgerModal {
  private ticked = new Set<string>();
  private end = monthEnd(addMonths(monthOf(todayISO()), -1));
  private closing = "";
  constructor(app: App, private plugin: BrewinLedgerPlugin, private account: Account | null = null) {
    super(app, "Check against a statement", "entry-window");
  }
  onOpen(): void {
    this.draw();
  }
  private draw(): void {
    const { store, settings } = this.plugin;
    const d = store.data();
    const el = this.contentEl;
    el.empty();
    const cur = (p: number) => money(p, settings.currency);
    const list = d.accounts.filter(reconcilable);
    if (!list.length) return void el.createDiv({ cls: C("muted"), text: "No account to check yet: it needs an opening balance." });
    const a = list.find((x) => x.name === this.account?.name) ?? list[0];
    this.account = a;
    const sign = isDebt(a.group) ? -1 : 1;
    const pick = selectField(el, "Account", list.map((x): [string, string] => [x.name, x.name]), a.name);
    pick.addEventListener("change", () => {
      this.account = list.find((x) => x.name === pick.value) ?? null;
      this.ticked.clear();
      this.draw();
    });
    const from = statementStart(a, a.agreed, d.rows);
    const last = lastAgreed(a.agreed);
    const form = el.createDiv({ cls: C("form") });
    const end = textField(form, "Statement ends", this.end, { type: "date" });
    const closing = textField(form, isDebt(a.group) ? "Owed at the end, it says" : "Closing balance, it says", this.closing, { money: true, placeholder: "0.00" });
    end.addEventListener("change", () => {
      if (!isISO(end.value)) return;
      this.end = end.value;
      this.draw();
    });
    const opening = openingFor(a, d.accounts, a.agreed, d.rows, from);
    el.createDiv({ cls: C("muted"), text: last ? `From ${niceDate(from)}, after the statement agreed to ${niceDate(last.date)}.` : `From ${niceDate(from)}: no statement agreed yet.` });
    const lines = statementLines(a, d.accounts, d.rows, from, this.end);
    const sum = el.createDiv({ cls: [C("card"), C("reconcile-sum")] });
    const box = el.createDiv({ cls: C("card") });
    const head = box.createDiv({ cls: C("card-head") });
    head.createDiv({ cls: C("card-title"), text: `${lines.length} entr${lines.length === 1 ? "y" : "ies"}` });
    const all = head.createEl("button", { text: "Tick all" });
    all.addEventListener("click", () => {
      for (const l of lines) this.ticked.add(l.row.id + l.row.date);
      this.closing = closing.value;
      this.draw();
    });
    const show = () => {
      const want = closing.value.trim() ? toPence(closing.value) : null;
      const ticked = lines.filter((l) => this.ticked.has(l.row.id + l.row.date)).reduce((s, l) => s + l.change, 0);
      sum.empty();
      const line = (k: string, v: string) => {
        const r = sum.createDiv({ cls: C("row") });
        r.createDiv({ cls: C("grow"), text: k });
        r.createDiv({ cls: C("num"), text: v });
      };
      line("At the start", opening === null ? "not known" : cur(opening * sign));
      line("Ticked", cur(ticked * sign));
      if (opening !== null) line("Comes to", cur((opening + ticked) * sign));
      if (want !== null && opening !== null) {
        const diff = want * sign - (opening + ticked);
        const r = sum.createDiv({ cls: [C("row"), diff ? C("worse") : C("good")] });
        r.createDiv({ cls: C("grow"), text: diff ? "Difference" : "It adds up" });
        r.createDiv({ cls: C("num"), text: diff ? cur(Math.abs(diff)) : "✓" });
        const left = lines.length - lines.filter((l) => this.ticked.has(l.row.id + l.row.date)).length;
        if (diff) sum.createDiv({ cls: C("muted"), text: "Look for an entry missing from the Ledger, one not on the statement, or a different amount." });
        else if (left) sum.createDiv({ cls: C("muted"), text: `${left} not ticked: if they aren't on the statement, their dates may be after it.` });
      }
    };
    closing.addEventListener("input", () => {
      this.closing = closing.value;
      show();
    });
    for (const l of lines) {
      const k = l.row.id + l.row.date;
      const r = box.createEl("label", { cls: [C("check"), C("tick-line")] });
      const c = r.createEl("input", { attr: { type: "checkbox", "aria-label": `${l.row.what || l.row.category}, ${niceDate(l.row.date)}, ${cur(l.change)}` } });
      c.checked = this.ticked.has(k);
      const m = r.createDiv({ cls: C("grow") });
      m.createDiv({ text: l.row.what || l.row.category });
      m.createDiv({ cls: C("muted"), text: niceDate(l.row.date) });
      r.createDiv({ cls: C("num"), text: cur(l.change * sign) });
      c.addEventListener("change", () => {
        if (c.checked) this.ticked.add(k);
        else this.ticked.delete(k);
        show();
      });
    }
    if (!lines.length) box.createDiv({ cls: C("muted"), text: "No entries in these dates." });
    show();

    this.foot({
      text: "Agree",
      act: async () => {
        const want = readMoney(closing, "the closing balance");
        if (want === null || opening === null) return false;
        const ticked = lines.filter((l) => this.ticked.has(l.row.id + l.row.date)).reduce((s, l) => s + l.change, 0);
        const diff = want * sign - (opening + ticked);
        if (diff) return void new Notice(`It's ${cur(Math.abs(diff))} out. Agree it once it adds up, or use Does this match the bank? to add the difference.`), false;
        if (this.end > todayISO()) return void new Notice("A statement ends on a day that's been."), false;
        await store.agree(a, this.end, want * sign);
        new Notice(`Agreed to ${niceDate(this.end)}: ${plainMoney(want)}. Changes on or before then will ask first.`);
        return true;
      },
    });
  }
}
