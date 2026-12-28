// Search every entry, across all months, and open any of them; or select several and change their
// category, account or name in one go.

import { App, Notice, Platform } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { ReceiptFilter, matcher } from "./search";
import { Row, mainOf, subOf } from "./table";
import { money } from "./money";
import { niceDate, todayISO } from "./dates";
import { C, LedgerModal, accountOptions, button, categoryOptions, iconButton, segments, selectField, sure, tappable, textField } from "./ui";
import { EntryModal } from "./entryModal";

const PAGE = 80;
const key = (r: Row): string => `${r.path}\n${r.raw}`;

export class SearchModal extends LedgerModal {
  private query = "";
  private receipts: ReceiptFilter = "any";
  private shown = PAGE;
  /** Selecting to change several: the rows picked, by where they are. */
  private picking = false;
  private picked = new Set<string>();
  constructor(app: App, private plugin: BrewinLedgerPlugin, query = "") {
    super(app, "Search entries", "search-window");
    this.query = query;
  }
  onOpen(): void {
    const el = this.contentEl;
    const row = el.createDiv({ cls: C("search-row") });
    const input = row.createEl("input", { cls: C("search"), attr: { type: "search", placeholder: "Name, amount, account, category, note or date", "aria-label": "Search entries", autocomplete: "off", enterkeyhint: "search" } });
    input.value = this.query;
    // On a phone the receipts filter and the hints wait behind a button, so the entries start higher.
    let open = !Platform.isPhone;
    const fold = createDiv({ cls: C("list") });
    const sliders = iconButton(row, "sliders-horizontal", "Filters and hints", () => {
      open = !open;
      show();
    });
    const show = () => {
      fold.toggleClass("is-hidden", !open);
      sliders.setAttr("aria-expanded", open ? "true" : "false");
    };
    show();
    el.append(fold);
    fold.createDiv({ cls: C("muted"), text: "Every word must match. >50 or <10 for amounts, 2026-11 or november for a month." });
    segments<ReceiptFilter>(fold, "Receipts", [["any", "All"], ["with", "Receipt"], ["without", "No receipt"]], this.receipts, (v) => {
      this.receipts = v;
      this.shown = PAGE;
      draw();
    });
    const head = el.createDiv({ cls: C("card-head") });
    const sum = head.createDiv({ cls: [C("card-title"), C("grow")] });
    const pick = button(head, "Select", { icon: "list-checks", label: "Select entries to change several at once", on: () => {
      this.picking = !this.picking;
      this.picked.clear();
      draw();
    } });
    const bar = el.createDiv({ cls: [C("card"), C("bulk")] });
    const list = el.createDiv({ cls: C("list") });

    const hits = (): Row[] => this.plugin.store.data().rows.filter(matcher(this.query, this.receipts)).sort((a, b) => b.date.localeCompare(a.date) || b.line - a.line);
    const drawBar = (found: Row[]) => {
      bar.empty();
      bar.toggleClass("is-hidden", !this.picking);
      if (!this.picking) return;
      const chosen = found.filter((r) => this.picked.has(key(r)));
      const top = bar.createDiv({ cls: C("row") });
      top.createDiv({ cls: [C("grow"), C("card-title")], text: `${chosen.length} selected` });
      button(top, chosen.length === found.length ? "Select none" : `Select all ${found.length}`, { on: () => {
        if (chosen.length === found.length) this.picked.clear();
        else for (const r of found) this.picked.add(key(r));
        draw();
      } });
      const { cats, rows, accounts } = this.plugin.store.data();
      const used = [...new Set(rows.map((r) => r.category))];
      const form = bar.createDiv({ cls: C("form") });
      const category = selectField(form, "Category", [["", "Leave as it is"], ...categoryOptions(cats, "spending", used).slice(1), ...categoryOptions(cats, "income", used).slice(1)], "");
      const account = selectField(form, "Account", [["", "Leave as it is"], ...accountOptions(accounts)], "");
      const what = textField(bar, "Name", "", { placeholder: "Leave as it is" });
      const go = button(bar, "Change selected", { cta: true, on: () => void (async () => {
        if (!chosen.length) return void new Notice("Select some entries first.");
        const patch = { category: category.value || undefined, account: account.value || undefined, what: what.value.trim() || undefined };
        if (!patch.category && !patch.account && !patch.what) return void new Notice("Pick a category or account, or type a name.");
        const moves = chosen.filter((r) => r.to).length;
        const detail = `${moves && patch.category ? `${moves} of them ${moves === 1 ? "is a move, which keeps" : "are moves, which keep"} its category. ` : ""}Undo puts them back.`;
        if (!(await sure(this.app, `Change ${chosen.length} entr${chosen.length === 1 ? "y" : "ies"}?`, detail, "Change"))) return;
        go.disabled = true;
        try {
          const n = await this.plugin.store.changeMany(chosen, patch);
          new Notice(`Changed ${n} entr${n === 1 ? "y" : "ies"}.`);
          this.picked.clear();
          draw();
        } catch (e) {
          new Notice((e as Error).message);
        } finally {
          go.disabled = false;
        }
      })() });
    };

    const draw = () => {
      const { settings } = this.plugin;
      const cur = (p: number) => money(p, settings.currency);
      const found = hits();
      const out = found.filter((r) => !r.to && r.amount < 0).reduce((s, r) => s - r.amount, 0);
      const inn = found.filter((r) => !r.to && r.amount > 0).reduce((s, r) => s + r.amount, 0);
      sum.setText(`${found.length} entr${found.length === 1 ? "y" : "ies"}${out ? ` · ${cur(out)} out` : ""}${inn ? ` · ${cur(inn)} in` : ""}`);
      pick.toggleClass("is-on", this.picking);
      pick.setAttr("aria-pressed", this.picking ? "true" : "false");
      drawBar(found);
      list.empty();
      const today = todayISO();
      for (const r of found.slice(0, this.shown)) {
        const e = list.createDiv({ cls: C("entry") });
        let box: HTMLInputElement | null = null;
        if (this.picking) {
          box = e.createEl("input", { attr: { type: "checkbox", "aria-label": `Select ${r.what || "entry"}, ${niceDate(r.date, today)}` } });
          box.checked = this.picked.has(key(r));
          box.addEventListener("click", (ev) => ev.stopPropagation());
          box.addEventListener("change", () => {
            if (box!.checked) this.picked.add(key(r));
            else this.picked.delete(key(r));
            drawBar(found);
          });
        }
        const main = e.createDiv({ cls: C("grow") });
        main.createDiv({ cls: C("entry-what"), text: r.what || (r.to ? "Moved" : "No name") });
        const bits = [niceDate(r.date, today), r.to ? `${r.account} → ${r.to}` : `${subOf(r.category) || mainOf(r.category) || "No category"} · ${r.account}`];
        if (r.receipts?.length) bits.push(`${r.receipts.length} receipt${r.receipts.length === 1 ? "" : "s"}`);
        if (r.note) bits.push(r.note);
        main.createDiv({ cls: C("muted"), text: bits.join(" · ") });
        e.createDiv({ cls: [C("num"), ...(r.to ? ["is-move"] : r.amount > 0 ? ["is-in"] : [])], text: r.to ? cur(r.amount) : `${r.amount > 0 ? "+" : ""}${cur(r.amount)}` });
        if (box) {
          // The whole row ticks it, so it's an easy target on a phone.
          e.addClass(C("tap"));
          e.addEventListener("click", () => box.click());
        } else {
          tappable(e, `Edit ${r.what || "entry"}, ${niceDate(r.date, today)}, ${cur(r.amount)}`, () => {
            this.close();
            new EntryModal(this.app, this.plugin, r).open();
          });
        }
      }
      if (found.length > this.shown) button(list, `Show ${Math.min(PAGE, found.length - this.shown)} more`, { on: () => {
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
