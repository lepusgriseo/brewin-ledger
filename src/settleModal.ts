// Settle up: the shared things you bought yourself, and one transfer back for the ones ticked.

import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { toSettle } from "./ledger";
import { money } from "./money";
import { niceDate, todayISO } from "./dates";
import { C, LedgerModal, accountOptions, checkField, selectField, textField } from "./ui";

export class SettleModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin) {
    super(app, "Settle up", "settle-window");
  }

  onOpen(): void {
    const { store, settings } = this.plugin;
    const d = store.data();
    const el = this.contentEl;
    const open = toSettle(d.rows, d.ix).rows;
    if (!open.length) {
      el.createDiv({ cls: C("muted"), text: "Nothing to pay back. Tick For joint when you buy something shared with your own money, and it shows here." });
      return;
    }
    el.createDiv({ cls: C("muted"), text: "Make the transfer in your bank app, then save it here." });
    const total = el.createDiv({ cls: C("hero-figure") });
    const on = new Set(open);
    const sum = () => {
      total.setText(money([...on].reduce((s, r) => s - r.amount, 0), settings.currency));
    };
    const list = el.createDiv({ cls: C("list") });
    for (const r of open) {
      const box = checkField(list, r.what || "No name", true, [niceDate(r.date), r.account].join(" · "));
      box.closest("label")!.createSpan({ cls: C("num"), text: money(-r.amount, settings.currency) });
      box.addEventListener("change", () => {
        if (box.checked) on.add(r);
        else on.delete(r);
        sum();
      });
    }
    sum();
    const form = el.createDiv({ cls: C("form") });
    const joints = d.accounts.filter((a) => a.owner === "joint");
    const mine = d.accounts.filter((a) => a.owner === "me" && a.spendable);
    const from = selectField(form, "From", accountOptions(joints), accountOptions(joints)[0]?.[0] ?? "");
    const last = [...d.rows].reverse().find((r) => r.for === "settle")?.to;
    const to = selectField(form, "To", accountOptions(mine), last ?? accountOptions(mine)[0]?.[0] ?? "");
    const date = textField(form, "Date", todayISO(), { type: "date" });
    this.foot({
      text: "Paid back",
      act: async () => {
        if (!from.value || !to.value) return void new Notice("Pick both accounts."), false;
        const paid = await store.settle([...on], from.value, to.value, date.value || todayISO());
        new Notice(`Settled ${money(paid, settings.currency)}.`);
        return true;
      },
    });
  }
}
