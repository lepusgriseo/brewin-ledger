// A payslip: what was earned, what came off it, and the pay it matches. Its file is attached to that pay,
// so the PDF is encrypted and renamed like a receipt.

import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { DEDUCTIONS, Payslip, hasSlip, lastEmployer, matchPay, netOf } from "./payslip";
import { payslipFm } from "./records";
import { newId } from "./store";
import { Entry, Row } from "./table";
import { money, plainMoney } from "./money";
import { isISO, niceDate, todayISO } from "./dates";
import { ReceiptBox } from "./receiptUi";
import { C, LedgerModal, accountOptions, checkField, readMoney, selectField, textField } from "./ui";

const entryOf = (r: Row): Entry => {
  const { path: _p, line: _l, raw: _r, ...e } = r;
  return e;
};

export class PayslipModal extends LedgerModal {
  private files: ReceiptBox;
  private pay: Row | null = null;
  private when = todayISO();
  private net = 0;
  private employer = "";
  constructor(app: App, private plugin: BrewinLedgerPlugin, private slip: Payslip | null = null) {
    super(app, slip ? "Payslip" : "Add a payslip", "entry-window");
    const d = plugin.store.data();
    this.pay = slip ? matchPay(slip, d.rows) : null;
    this.files = new ReceiptBox(plugin, this.contentEl, () => ({ date: this.when, what: `${this.employer || "Pay"} payslip`, amount: this.net }), this.pay?.receipts ?? []);
  }
  onClose(): void {
    super.onClose();
    this.files.close();
  }
  onOpen(): void {
    const { store, settings } = this.plugin;
    const d = store.data();
    const s = this.slip;
    const cur = (p: number) => money(p, settings.currency);
    const el = this.contentEl;
    const form = el.createDiv({ cls: C("form") });
    const date = textField(form, "Paid on", s?.date ?? todayISO(), { type: "date" });
    const employer = textField(form, "Employer", s?.employer ?? lastEmployer(d.payslips), { placeholder: "Who pays you" });
    const gross = textField(form, "Gross pay", s ? plainMoney(s.gross) : "", { money: true, placeholder: "0.00" });
    const cuts = DEDUCTIONS.map(([k, label]) => ({ k, box: textField(form, `${label}${k === "studentLoan" || k === "other" ? " (optional)" : ""}`, s && s[k] ? plainMoney(s[k]) : "", { money: true, placeholder: "0.00" }) }));
    const net = textField(form, "Net pay", s ? plainMoney(s.net) : "", { money: true, placeholder: "worked out" });
    const sum = el.createDiv({ cls: C("muted") });
    const spend = d.accounts.filter((a) => a.group === "Current" || a.spendable);
    const into = selectField(el, "Paid into", accountOptions(spend.length ? spend : d.accounts), this.pay?.account ?? spend[0]?.name ?? "");
    const found = el.createDiv({ cls: C("muted") });
    const add = checkField(el, "Add the pay as income", !s, "When it isn't in the Ledger yet.");
    const incomeCat = d.cats.find((c) => c.kind === "income")?.name ?? "Salary";

    const pence = (b: HTMLInputElement) => (b.value.trim() ? readMoney(b) : 0);
    const figures = () => {
      const parts = { gross: pence(gross) ?? 0, tax: 0, ni: 0, pension: 0, studentLoan: 0, other: 0 };
      for (const c of cuts) parts[c.k] = pence(c.box) ?? 0;
      const worked = netOf(parts);
      const typed = net.value.trim() ? readMoney(net) : null;
      return { parts, worked, net: typed ?? worked };
    };
    const refresh = () => {
      const f = figures();
      this.when = isISO(date.value) ? date.value : todayISO();
      this.employer = employer.value.trim();
      this.net = f.net;
      net.placeholder = f.parts.gross ? plainMoney(f.worked) : "worked out";
      sum.setText(f.parts.gross ? (f.net === f.worked ? `Take-home ${cur(f.net)}.` : `That leaves ${cur(f.worked)}, not ${cur(f.net)}: ${cur(Math.abs(f.worked - f.net))} isn't accounted for.`) : "");
      this.pay = f.net > 0 ? matchPay({ date: this.when, net: f.net, entry: s?.entry ?? null }, d.rows) : null;
      found.setText(this.pay ? `Goes with ${this.pay.what || "pay"} of ${cur(this.pay.amount)} on ${niceDate(this.pay.date, todayISO())}. Its file is kept with that.` : f.net > 0 ? `No pay of ${cur(f.net)} within four days of then.` : "");
      add.closest(`.${C("check")}`)?.toggleClass("is-hidden", !!this.pay || f.net <= 0);
    };
    for (const b of [date, employer, gross, net, ...cuts.map((c) => c.box)]) b.addEventListener("input", refresh);
    refresh();
    this.files.draw(el);

    this.foot(
      {
        text: "Save",
        act: async () => {
          await this.files.ready();
          refresh();
          const f = figures();
          if (!isISO(date.value) || f.parts.gross <= 0) return void new Notice("A payslip needs the day it was paid and the gross pay."), false;
          if (f.net <= 0) return void new Notice("Nothing would be left: check the figures."), false;
          if (!s && hasSlip(d.payslips, this.employer, this.when)) return void new Notice("There's already a payslip from them that day."), false;
          let entry = this.pay?.id ?? null;
          if (this.pay) {
            const kept = this.files.kept;
            const was = this.pay.receipts ?? [];
            if (this.files.fresh.length || kept.length !== was.length) await store.change(this.pay, { ...entryOf(this.pay), receipts: kept }, this.files.fresh);
          } else if (add.checked) {
            if (!into.value) return void new Notice("Pick the account it was paid into."), false;
            const e: Entry = { date: this.when, amount: f.net, what: this.employer || "Pay", category: incomeCat, account: into.value, to: null, for: "", note: "", id: newId() };
            await store.add(e, this.files.fresh);
            entry = e.id;
          } else if (this.files.any) return void new Notice("The payslip's file goes with its pay: log the pay, or tick Add the pay as income."), false;
          const next: Omit<Payslip, "path"> = { date: this.when, employer: this.employer, ...f.parts, net: f.net, entry };
          const name = `${this.when} ${this.employer || "Payslip"}`;
          if (!s) await store.createNote("payslips", name, payslipFm(next));
          else {
            await store.updateNote(s.path, payslipFm(next), "edit a payslip");
            await store.renameNote(s.path, name);
          }
          return true;
        },
      },
      s ? { text: "Delete", ask: "Delete this payslip? The pay it goes with stays.", act: () => store.trashNote(s.path) } : undefined,
    );
  }
}
