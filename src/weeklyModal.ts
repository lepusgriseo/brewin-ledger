// The weekly money check, about two minutes: sort what was guessed, check balances not checked lately,
// confirm bills, and settle up. Each step says when there's nothing to do.

import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { toSettle, whole } from "./ledger";
import { CHECK_NOTE, upcoming } from "./bills";
import { isToSort, placeMove } from "./sealed";
import { money, plainMoney } from "./money";
import { addDays, niceDate, todayISO } from "./dates";
import { toCheck } from "./weekly";
import { isDebt } from "./loan";
import { C, LedgerModal, button, readMoney, textField } from "./ui";
import { EntryModal } from "./entryModal";
import { BillModal } from "./recordModals";
import { SettleModal } from "./settleModal";

export class WeeklyModal extends LedgerModal {
  private unsub: (() => void) | null = null;
  private body: HTMLElement | null = null;
  constructor(app: App, private plugin: BrewinLedgerPlugin) {
    super(app, "Weekly money check", "weekly-window");
  }
  onOpen(): void {
    this.contentEl.createDiv({ cls: C("muted"), text: "Four steps, about two minutes. Anything opened here comes back to this list." });
    this.body = this.contentEl.createDiv({ cls: C("list") });
    this.unsub = this.plugin.store.onChange(() => this.draw());
    this.draw();
    this.foot({
      text: "Done for this week",
      act: async () => {
        this.plugin.settings.weeklyDone = todayISO();
        await this.plugin.saveSettings();
        new Notice("Weekly check done.");
        return true;
      },
    });
  }
  onClose(): void {
    this.unsub?.();
    super.onClose();
  }
  private draw(): void {
    const el = this.body;
    if (!el) return;
    const { store, settings } = this.plugin;
    if (!store.isOpen) return void this.close();
    // Not while a balance is being typed: it would lose what's typed.
    if (el.contains(activeDocument.activeElement) && activeDocument.activeElement?.tagName === "INPUT") return;
    el.empty();
    const d = store.data();
    const today = todayISO();
    const cur = (p: number) => money(p, settings.currency);
    const step = (n: number, title: string, done: string, count: number) => {
      const c = el.createDiv({ cls: C("card") });
      const h = c.createDiv({ cls: C("card-head") });
      h.createDiv({ cls: C("card-title"), text: `${n} · ${title}` });
      if (!count) h.createDiv({ cls: [C("badge"), C("is-done")], text: `✓ ${done}` });
      return c;
    };
    const line = (c: HTMLElement, text: string, act: string, on: () => void) => {
      const r = c.createDiv({ cls: C("row") });
      r.createDiv({ cls: C("grow"), text });
      button(r, act, { on });
    };

    const sort = d.rows.filter((r) => isToSort(r.note));
    const s1 = step(1, "Sort", "nothing to sort", sort.length + d.moves.length);
    for (const r of sort) line(s1, `${r.what}: ${cur(Math.abs(r.amount))}, ${niceDate(r.date, today)}`, "Sort", () => new EntryModal(this.app, this.plugin, r).open());
    for (const m of d.moves) {
      const at = placeMove(m, d.accounts);
      line(s1, `Moved ${cur(Math.abs(m.amount))}, ${niceDate(m.date, today)}`, "Finish", () => new EntryModal(this.app, this.plugin, null, { move: true, amount: Math.abs(m.amount), what: m.what, date: m.date, waiting: m.id, receipts: m.receipts, account: at.from ?? undefined, to: at.to ?? undefined, note: m.note }).open());
    }

    const stale = toCheck(d.accounts, today);
    const s2 = step(2, "Balances", "all checked this week", stale.length);
    if (stale.length) s2.createDiv({ cls: C("muted"), text: "Type what the bank says. Any difference is added as an Adjustment. Leave any you can't see now." });
    for (const a of stale) {
      const now = whole(a, d.accounts, d.rows, today) ?? 0;
      const sign = isDebt(a.group) ? -1 : 1;
      const r = s2.createDiv({ cls: C("inline") });
      const i = textField(r, `${a.name}${a.checked ? `, checked ${niceDate(a.checked, today)}` : ", never checked"}`, "", { money: true, placeholder: plainMoney(now * sign) });
      button(r, "Check", { on: () => void (async () => {
        const v = readMoney(i);
        if (v === null) return;
        i.blur();
        const diff = await store.check(a, v * sign);
        new Notice(diff ? `${a.name}: ${cur(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than the entries say. Added as an Adjustment.` : `${a.name} matches.`);
      })().catch((e: Error) => new Notice(e.message)) });
    }

    const check = d.rows.filter((r) => r.note === CHECK_NOTE);
    const drafts = d.bills.filter((b) => !b.active && !b.lastPosted);
    const s3 = step(3, "Bills", "nothing to confirm", check.length + drafts.length);
    for (const r of check) line(s3, `${r.what}: was it ${cur(Math.abs(r.amount))}? ${niceDate(r.date, today)}`, "Check", () => new EntryModal(this.app, this.plugin, r).open());
    for (const b of drafts) line(s3, `${b.name}: a draft bill`, "Confirm", () => new BillModal(this.app, this.plugin, b).open());
    const soon = upcoming(d.bills.filter((b) => b.active), addDays(today, 1), addDays(today, 7));
    if (soon.length) s3.createDiv({ cls: C("muted"), text: `This week: ${soon.map((u) => `${u.bill.name} ${cur(u.amount)} ${niceDate(u.date, today)}`).join(" · ")}` });

    const owed = d.accounts.some((a) => a.owner === "joint") ? toSettle(d.rows, d.ix) : { rows: [], total: 0 };
    const s4 = step(4, "Settle up", "nothing owed", owed.rows.length);
    if (owed.rows.length) line(s4, `Joint owes you ${cur(owed.total)} for ${owed.rows.length} purchase${owed.rows.length === 1 ? "" : "s"}`, "Settle up", () => new SettleModal(this.app, this.plugin).open());
  }
}
