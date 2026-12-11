// Budgets for tags: one figure for everything tagged, whatever its category.

import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { asTag, tagTotals } from "./tags";
import { incomeNames } from "./ledger";
import { plainMoney, toPence } from "./money";
import { same } from "./table";
import { C, LedgerModal, button, textField } from "./ui";

export class TagBudgetModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin) {
    super(app, "Budgets for tags");
  }
  onOpen(): void {
    const { store } = this.plugin;
    const d = store.data();
    const el = this.contentEl;
    el.createDiv({ cls: C("muted"), text: "A budget for everything with a tag, whatever its category: a trip, a house move. Tag an entry by writing #paris-trip in its note. Leave a budget empty for none." });
    const list = el.createDiv({ cls: C("list") });
    const rows: { tag: string; input: HTMLInputElement; was: number | null }[] = [];
    const add = (tag: string) => {
      const was = d.tagBudgets.find((b) => same(b.tag, tag))?.budget ?? null;
      const input = textField(list, `#${tag}`, was === null ? "" : plainMoney(was), { money: true, placeholder: "No budget" });
      rows.push({ tag, input, was });
    };
    const tags = [...tagTotals(d.rows, d.ix, incomeNames(d.cats)).map((t) => t.tag), ...d.tagBudgets.map((b) => b.tag)];
    for (const t of tags.filter((x, i) => tags.findIndex((y) => same(x, y)) === i)) add(t);
    const fresh = el.createDiv({ cls: C("inline") });
    const name = textField(fresh, "A new tag", "", { placeholder: "house-move" });
    const addBtn = button(fresh, "Add", { icon: "plus", on: () => {
      const t = asTag(name.value);
      if (!t) return name.focus();
      if (!rows.some((r) => same(r.tag, t))) add(t);
      name.value = "";
      rows.find((r) => same(r.tag, t))!.input.focus();
    } });
    // Enter here adds the tag, rather than saving the window.
    name.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      addBtn.click();
    });
    this.foot({
      text: "Save",
      act: async () => {
        for (const r of rows) {
          const v = r.input.value.trim() ? toPence(r.input.value) : null;
          if (r.input.value.trim() && v === null) return void new Notice(`The budget for #${r.tag} isn't an amount.`), r.input.focus(), false;
          const next = v === null ? null : Math.abs(v);
          if (next !== r.was) await store.setTagBudget(r.tag, next);
        }
        return true;
      },
    });
  }
}
