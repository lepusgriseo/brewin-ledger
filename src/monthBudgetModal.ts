// A different budget for one month, such as December: kept as "Other months" rows in Budget.md, so
// every other month keeps the usual budget.

import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { budgetAt } from "./budgets";
import { monthName } from "./dates";
import { money, plainMoney, toPence } from "./money";
import { same } from "./table";
import { C, LedgerModal, textField } from "./ui";

export class MonthBudgetModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin, private month: string) {
    super(app, `Budget for ${monthName(month)} only`, "budget-window");
  }
  onOpen(): void {
    const { store, settings } = this.plugin;
    const d = store.data();
    const cur = (p: number | null) => (p === null ? "none" : money(p, settings.currency));
    const usual = budgetAt(this.month, d.cats, d.other.filter((o) => !(o.only && o.month === this.month))).filter((c) => c.kind === "spending");
    const now = store.plainCatsAt(this.month);
    const hasJoint = d.accounts.some((a) => a.owner === "joint");
    const el = this.contentEl;
    el.createDiv({ cls: C("muted"), text: `What each category may take in ${monthName(this.month)} alone. Every other month keeps the usual budget. Empty a box for no budget that month; put the usual figure back to undo it.` });
    const list = el.createDiv({ cls: C("list") });
    const rows: { name: string; mine: HTMLInputElement; joint: HTMLInputElement | null; usual: { mine: number | null; joint: number | null } }[] = [];
    for (const u of usual) {
      const c = now.find((x) => same(x.name, u.name)) ?? u;
      const only = d.other.some((o) => o.only && o.month === this.month && same(o.category, u.name));
      const row = list.createDiv({ cls: C("month-row") });
      row.createDiv({ cls: C("card-title"), text: only ? `${u.name} · this month only` : u.name });
      const mine = textField(row, `Mine (usually ${cur(u.mine)})`, c.mine === null ? "" : plainMoney(c.mine), { money: true, placeholder: "–" });
      const joint = hasJoint ? textField(row, `Joint (usually ${cur(u.joint)})`, c.joint === null ? "" : plainMoney(c.joint), { money: true, placeholder: "–" }) : null;
      rows.push({ name: u.name, mine, joint, usual: { mine: u.mine, joint: u.joint } });
    }
    if (!rows.length) el.createDiv({ cls: C("muted"), text: "There are no spending categories yet." });
    this.foot({
      text: "Save",
      act: async () => {
        const read = (i: HTMLInputElement | null, was: number | null): number | null | undefined => {
          if (!i) return was;
          if (!i.value.trim()) return null;
          const v = toPence(i.value);
          return v === null ? undefined : Math.abs(v);
        };
        const changes: { category: string; mine: number | null; joint: number | null }[] = [];
        for (const r of rows) {
          const mine = read(r.mine, r.usual.mine);
          const joint = read(r.joint, r.usual.joint);
          if (mine === undefined || joint === undefined) return void new Notice(`The budget for ${r.name} isn't an amount.`), (mine === undefined ? r.mine : r.joint)!.focus(), false;
          changes.push({ category: r.name, mine, joint });
        }
        await store.saveMonthBudget(this.month, changes.map((c) => {
          const u = rows.find((r) => r.name === c.category)!.usual;
          // The usual figures back: no row for this month.
          return c.mine === u.mine && c.joint === u.joint ? { ...c, back: true } : { ...c, back: false };
        }));
        return true;
      },
    });
  }
}
