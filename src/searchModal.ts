// Search every entry, across all months, and open any of them.

import { App } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { ReceiptFilter, matcher } from "./search";
import { mainOf, subOf } from "./table";
import { money } from "./money";
import { niceDate, todayISO } from "./dates";
import { C, LedgerModal, button, segments, tappable } from "./ui";
import { EntryModal } from "./entryModal";

const PAGE = 80;

export class SearchModal extends LedgerModal {
  private query = "";
  private receipts: ReceiptFilter = "any";
  private shown = PAGE;
  constructor(app: App, private plugin: BrewinLedgerPlugin, query = "") {
    super(app, "Search entries", "search-window");
    this.query = query;
  }
  onOpen(): void {
    const el = this.contentEl;
    const input = el.createEl("input", { cls: C("search"), attr: { type: "search", placeholder: "Name, amount, account, category, note or date", "aria-label": "Search entries", autocomplete: "off", enterkeyhint: "search" } });
    input.value = this.query;
    el.createDiv({ cls: C("muted"), text: "Every word must match. >50 or <10 for amounts, 2026-11 or november for a month." });
    segments<ReceiptFilter>(el, "Receipts", [["any", "All"], ["with", "With a receipt"], ["without", "Without"]], this.receipts, (v) => {
      this.receipts = v;
      this.shown = PAGE;
      draw();
    });
    const sum = el.createDiv({ cls: C("card-title") });
    const list = el.createDiv({ cls: C("list") });
    const draw = () => {
      const { store, settings } = this.plugin;
      const cur = (p: number) => money(p, settings.currency);
      const hits = store.data().rows.filter(matcher(this.query, this.receipts)).sort((a, b) => b.date.localeCompare(a.date) || b.line - a.line);
      const out = hits.filter((r) => !r.to && r.amount < 0).reduce((s, r) => s - r.amount, 0);
      const inn = hits.filter((r) => !r.to && r.amount > 0).reduce((s, r) => s + r.amount, 0);
      sum.setText(`${hits.length} entr${hits.length === 1 ? "y" : "ies"}${out ? ` · ${cur(out)} out` : ""}${inn ? ` · ${cur(inn)} in` : ""}`);
      list.empty();
      const today = todayISO();
      for (const r of hits.slice(0, this.shown)) {
        const e = list.createDiv({ cls: C("entry") });
        const main = e.createDiv({ cls: C("grow") });
        main.createDiv({ cls: C("entry-what"), text: r.what || (r.to ? "Moved" : "No name") });
        const bits = [niceDate(r.date, today), r.to ? `${r.account} → ${r.to}` : `${subOf(r.category) || mainOf(r.category) || "No category"} · ${r.account}`];
        if (r.receipts?.length) bits.push(`${r.receipts.length} receipt${r.receipts.length === 1 ? "" : "s"}`);
        if (r.note) bits.push(r.note);
        main.createDiv({ cls: C("muted"), text: bits.join(" · ") });
        e.createDiv({ cls: [C("num"), ...(r.to ? ["is-move"] : r.amount > 0 ? ["is-in"] : [])], text: r.to ? cur(r.amount) : `${r.amount > 0 ? "+" : ""}${cur(r.amount)}` });
        tappable(e, `Edit ${r.what || "entry"}, ${niceDate(r.date, today)}, ${cur(r.amount)}`, () => {
          this.close();
          new EntryModal(this.app, this.plugin, r).open();
        });
      }
      if (hits.length > this.shown) button(list, `Show ${Math.min(PAGE, hits.length - this.shown)} more`, { on: () => {
        this.shown += PAGE;
        draw();
      } });
    };
    input.addEventListener("input", () => {
      this.query = input.value;
      this.shown = PAGE;
      draw();
    });
    draw();
    window.setTimeout(() => input.focus(), 50);
  }
}
