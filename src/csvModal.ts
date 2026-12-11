// Checking an account against the bank's CSV file. The file is read on this device and never sent or
// saved: only the entries you tick are added, and the amounts you tick are changed.

import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { Account, findAccount, isSetUp } from "./ledger";
import { BankLine, Columns, Compared, bankLines, cleanName, compare, guessColumns, parseCsv } from "./csv";
import { Entry } from "./table";
import { Payee, exact } from "./payees";
import { money } from "./money";
import { niceDate } from "./dates";
import { newId } from "./store";
import { C, LedgerModal, accountOptions, button, checkField, selectField, sure, tappable } from "./ui";
import { EntryModal } from "./entryModal";

/** Accounts a bank sends a statement for. */
export const checkable = (accounts: Account[]): Account[] => accounts.filter((a) => !a.closed && !a.potOf && !a.typed && a.owner !== "other" && a.group !== "Person" && isSetUp(a));

export class CsvModal extends LedgerModal {
  private rows: string[][] = [];
  private cols: Columns | null = null;
  private fileName = "";
  private add = new Set<number>();
  private fix = new Set<number>();
  constructor(app: App, private plugin: BrewinLedgerPlugin, private account = "") {
    super(app, "Check against the bank's file", "csv-window");
  }
  private unsub: (() => void) | null = null;
  onOpen(): void {
    // Changed elsewhere, or undone: compared again.
    this.unsub = this.plugin.store.onChange(() => (this.plugin.store.isOpen ? this.draw() : this.close()));
    this.draw();
  }
  onClose(): void {
    this.unsub?.();
    super.onClose();
  }
  private draw(): void {
    const el = this.contentEl;
    el.empty();
    const { store, settings } = this.plugin;
    const d = store.data();
    const cur = (p: number) => money(p, settings.currency);
    const list = checkable(d.accounts);
    if (!list.length) return void el.createDiv({ cls: C("muted"), text: "Set up an account first." });
    el.createDiv({ cls: C("muted"), text: "Download a CSV file of the account from your bank, then pick it here. It's read on this device and isn't saved or sent anywhere. Nothing changes until you choose what to add." });
    const top = el.createDiv({ cls: C("form") });
    if (!list.some((a) => a.name === this.account)) this.account = list[0].name;
    const acct = selectField(top, "Account", accountOptions(list), this.account);
    acct.addEventListener("change", () => {
      this.account = acct.value;
      this.add.clear();
      this.fix.clear();
      this.draw();
    });
    const pick = top.createDiv({ cls: C("field") });
    pick.createSpan({ cls: C("field-label"), text: "The bank's file" });
    const input = pick.createEl("input", { cls: "is-hidden", attr: { type: "file", accept: ".csv,text/csv,text/plain", "aria-label": "The bank's CSV file" } });
    button(pick, this.fileName ? "Choose another" : "Choose the file", { icon: "file-up", on: () => input.click() });
    input.addEventListener("change", () => void (async () => {
      const f = input.files?.[0];
      if (!f) return;
      if (f.size > 10e6) return void new Notice("That file is too big for a bank statement.");
      this.rows = parseCsv(await f.text());
      this.cols = guessColumns(this.rows);
      this.fileName = f.name;
      this.add.clear();
      this.fix.clear();
      this.draw();
    })());
    if (this.fileName) pick.createSpan({ cls: C("muted"), text: this.fileName });
    if (!this.cols) return;

    const a = findAccount(d.ix, this.account)!;
    const c = this.cols;
    this.drawColumns(el, c);
    const lines = bankLines(this.rows, c);
    if (!lines.length) return void el.createDiv({ cls: [C("callout"), "is-over"], text: "No lines with a date and an amount were found. Check the columns above." });
    const res = compare(lines, a, d.accounts, d.rows);
    const first = !this.add.size && !this.fix.size;
    if (first) res.missing.forEach((m) => this.add.add(m.at));

    const sum = el.createDiv({ cls: C("card-title") });
    sum.setText(`${niceDate(res.from)} to ${niceDate(res.to)}: ${res.matched.length} in both · ${res.missing.length} missing · ${res.different.length} different · ${res.onlyLedger.length} only in the Ledger`);
    this.drawMissing(el, res, cur);
    this.drawDifferent(el, res, cur);
    this.drawOnly(el, res, cur);
    if (res.matched.length) {
      const det = el.createEl("details", { cls: C("card") });
      det.createEl("summary", { text: `${res.matched.length} in both` });
      for (const m of res.matched) det.createDiv({ cls: C("muted"), text: `${niceDate(m.bank.date)} · ${m.row.what} · ${cur(m.bank.amount)}${m.days ? ` · ${m.days} day${m.days === 1 ? "" : "s"} apart` : ""}` });
    }
    const n = res.missing.filter((m) => this.add.has(m.at)).length;
    const k = res.different.filter((x) => this.fix.has(x.bank.at)).length;
    this.foot({
      text: n || k ? [n ? `Add ${n}` : "", k ? `change ${k}` : ""].filter(Boolean).join(", ").replace(/^./, (x) => x.toUpperCase()) : "Close",
      act: async () => {
        if (!n && !k) return true;
        if (!(await sure(this.app, `${n ? `Add ${n} entr${n === 1 ? "y" : "ies"}` : ""}${n && k ? " and " : ""}${k ? `change ${k} amount${k === 1 ? "" : "s"}` : ""}?`, "Undo takes them back.", "Go ahead"))) return false;
        await this.apply(res, a);
        return false;
      },
    });
  }

  private drawColumns(el: HTMLElement, c: Columns): void {
    const det = el.createEl("details", { cls: C("card") });
    const width = Math.max(...this.rows.slice(0, 40).map((r) => r.length));
    const names: [string, string][] = [["-1", "None"], ...[...Array(width).keys()].map((i): [string, string] => [String(i), (c.head ? this.rows[0][i] : "") || `Column ${i + 1}`])];
    const ok = c.date >= 0 && (c.amount >= 0 || (c.out >= 0 && c.in >= 0));
    det.open = !ok;
    det.createEl("summary", { text: ok ? "Columns: as guessed. Open to change them." : "Columns: say which is which" });
    const form = det.createDiv({ cls: C("form") });
    const sel = (label: string, k: "date" | "text" | "amount" | "out" | "in") => {
      const s = selectField(form, label, names, String(c[k]));
      s.addEventListener("change", () => {
        c[k] = Number(s.value);
        if (k === "amount" && c.amount >= 0) c.out = c.in = -1;
        if ((k === "out" || k === "in") && c[k] >= 0) c.amount = -1;
        this.redo();
      });
    };
    sel("Date", "date");
    sel("Description", "text");
    sel("Amount", "amount");
    sel("Or paid out", "out");
    sel("And paid in", "in");
    const order = selectField(form, "Dates are", [["dmy", "Day first"], ["mdy", "Month first"], ["ymd", "Year first"]], c.order);
    order.addEventListener("change", () => {
      c.order = order.value as Columns["order"];
      this.redo();
    });
    const head = checkField(det, "The first line is headings", c.head);
    head.addEventListener("change", () => {
      c.head = head.checked;
      this.redo();
    });
    const flip = checkField(det, "Spending is shown as plus", c.flip, "Card statements often do.");
    flip.addEventListener("change", () => {
      c.flip = flip.checked;
      this.redo();
    });
  }
  private redo(): void {
    this.add.clear();
    this.fix.clear();
    this.draw();
  }

  private drawMissing(el: HTMLElement, res: Compared, cur: (p: number) => string): void {
    if (!res.missing.length) return;
    const box = el.createDiv({ cls: C("card") });
    box.createDiv({ cls: C("card-title"), text: "On the bank's file, not in the Ledger" });
    box.createDiv({ cls: C("muted"), text: "Ticked ones are added. A name the Ledger knows brings its category; the rest are marked to sort." });
    for (const m of res.missing) {
      const t = checkField(box, `${niceDate(m.date)} · ${cleanName(m.text)} · ${m.amount > 0 ? "+" : ""}${cur(m.amount)}`, this.add.has(m.at), m.text);
      t.addEventListener("change", () => {
        if (t.checked) this.add.add(m.at);
        else this.add.delete(m.at);
        this.draw();
      });
    }
  }
  private drawDifferent(el: HTMLElement, res: Compared, cur: (p: number) => string): void {
    if (!res.different.length) return;
    const box = el.createDiv({ cls: C("card") });
    box.createDiv({ cls: C("card-title"), text: "Probably the same, but the amount differs" });
    for (const x of res.different) {
      const t = checkField(box, `${x.row.what}, ${niceDate(x.row.date)}: ${cur(Math.abs(x.row.amount))} here, ${cur(Math.abs(x.bank.amount))} at the bank`, this.fix.has(x.bank.at), x.row.to ? "A move: change it in the entry." : `Tick to use the bank's amount. Bank: ${x.bank.text}`);
      t.disabled = !!x.row.to;
      t.addEventListener("change", () => {
        if (t.checked) this.fix.add(x.bank.at);
        else this.fix.delete(x.bank.at);
        this.draw();
      });
    }
  }
  private drawOnly(el: HTMLElement, res: Compared, cur: (p: number) => string): void {
    if (!res.onlyLedger.length) return;
    const box = el.createDiv({ cls: C("card") });
    box.createDiv({ cls: C("card-title"), text: "In the Ledger, not on the bank's file" });
    box.createDiv({ cls: C("muted"), text: "Perhaps not through yet, logged on the wrong account, or a mistake. Tap one to look." });
    for (const r of res.onlyLedger) {
      const e = box.createDiv({ cls: C("entry") });
      e.createDiv({ cls: C("grow"), text: `${niceDate(r.date)} · ${r.what || "No name"}` });
      e.createDiv({ cls: C("num"), text: cur(r.amount) });
      tappable(e, `Open ${r.what || "entry"}, ${niceDate(r.date)}`, () => new EntryModal(this.app, this.plugin, r).open());
    }
  }

  private async apply(res: Compared, a: Account): Promise<void> {
    const { store } = this.plugin;
    const d = store.data();
    let added = 0;
    let changed = 0;
    for (const m of res.missing.filter((x) => this.add.has(x.at))) {
      await store.add(this.entryFor(m, a, d.payees));
      added++;
    }
    for (const x of res.different.filter((y) => this.fix.has(y.bank.at) && !y.row.to)) {
      const { path: _p, line: _l, raw: _r, ...e } = x.row;
      await store.change(x.row, { ...e, amount: x.bank.amount });
      changed++;
    }
    this.add.clear();
    this.fix.clear();
    new Notice([added ? `Added ${added}` : "", changed ? `changed ${changed}` : ""].filter(Boolean).join(", ") + ".");
    this.draw();
  }
  private entryFor(m: BankLine, a: Account, payees: Payee[]): Entry {
    const name = cleanName(m.text);
    const p = exact(payees, name);
    const known = p && !p.to && p.income === m.amount > 0 ? p : null;
    return { date: m.date, amount: m.amount, what: known?.what ?? name, category: known?.category ?? "", account: a.name, to: null, for: known?.joint ? "joint" : "", note: known ? "" : "to sort", id: newId() };
  }
}
