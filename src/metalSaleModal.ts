// A sale of metal. Pick a product and how many; it fills in which purchases they come from, oldest first,
// and shows the gain or loss on each before anything is saved. The split can be changed: for Capital
// Gains Tax the choice can matter, when one purchase of a product is exempt and another isn't.

import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { MetalProblems, Problems, allocate } from "./metals";
import { Sale, previewSale, sellable, sourcesFor } from "./metalSales";
import { money, plainMoney, toPence } from "./money";
import { isISO, niceDate, todayISO } from "./dates";
import { everydayAccount, ledgerStart, payers } from "./metalModal";
import { C, LedgerModal, accountOptions, button, chip, field, selectField, textField } from "./ui";

export class SaleModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin, private sale: Sale | null = null, private product = "") {
    super(app, sale ? `Sale of ${sale.product}` : "Record a sale", "entry-window");
  }
  onOpen(): void {
    const { store, settings } = this.plugin;
    const d = store.data();
    const s = this.sale;
    const today = todayISO();
    const cur = (p: number) => money(p, settings.currency);
    const signed = (p: number) => `${p < 0 ? "−" : "+"}${cur(Math.abs(p))}`;
    const el = this.contentEl;
    // The sale being changed doesn't count against its own lots.
    const others = s ? d.disposals.filter((x) => x.sale !== s.sale) : d.disposals;

    // The product first and the full width: names like "2023 Year of the Rabbit Silver Coin 1kg" are long.
    const product = selectField(el, "Product", [], "");
    const form = el.createDiv({ cls: C("form") });
    const date = textField(form, "Date sold", s?.date ?? today, { type: "date" });
    const qty = textField(form, "Quantity", s ? String(s.quantity) : "1");
    qty.inputMode = "numeric";
    const pay = el.createDiv({ cls: C("form") });
    const received = textField(pay, "Received, after fees", s ? plainMoney(s.received) : "", { money: true, placeholder: "What reached you" });
    const fees = textField(pay, "Fees taken (optional)", s?.fees ? plainMoney(s.fees) : "", { money: true, placeholder: "For the record" });
    const more = el.createDiv({ cls: C("form") });
    const buyer = textField(more, "Buyer", s?.buyer ?? "", { placeholder: "Who bought it" });
    const who = payers(d.accounts);
    const paidRow = s?.payment ? d.rows.find((r) => r.id === s.payment) : undefined;
    const into = selectField(more, "Paid into", [["", "Not logged"], ...accountOptions(who, paidRow?.to ?? "")], s ? (paidRow?.to ?? "") : "");
    const intoHint = el.createDiv({ cls: C("muted") });
    let intoTouched = !!s;
    into.addEventListener("change", () => (intoTouched = true));
    const everyday = everydayAccount(d.accounts, d.rows, today);
    const start = ledgerStart(d.accounts);

    // Which purchases the items come from, and what each gives.
    const card = el.createDiv({ cls: C("card") });
    const head = card.createDiv({ cls: C("card-head") });
    head.createDiv({ cls: C("card-title"), text: "From these purchases" });
    const oldest = button(head, "Oldest first", { icon: "rotate-ccw", label: "Take the oldest purchases first", on: () => ((touched = false), refresh()) });
    const list = card.createDiv();
    const allocError = card.createDiv({ cls: C("field-error") });
    const totals = card.createDiv();
    el.createDiv({ cls: C("muted"), text: "Recorded for your records — not tax advice. Check with HMRC or an accountant." });
    const notes = field(el, "Notes (optional)").createEl("textarea", { attr: { rows: "2" } });
    notes.value = s?.notes ?? "";

    /** Items from each lot, by lot id. Filled oldest first until you change one. */
    const alloc = new Map<string, number>(s ? s.parts.map((p) => [p.lot.id, p.disposal.quantity]) : []);
    let touched = !!s;
    const inputs = new Map<string, HTMLInputElement>();
    const num = (i: HTMLInputElement) => (i.value.trim() ? Number(i.value.trim()) : NaN);
    const when = () => (isISO(date.value) ? date.value : today);

    const fillProducts = () => {
      const keep = product.value || s?.product || this.product;
      const options = sellable(d.lots, others, when());
      product.empty();
      for (const o of options) product.createEl("option", { value: o.product, text: `${o.product} (${o.quantity} held)` });
      if (!options.length) product.createEl("option", { value: "", text: "Nothing held on that date" });
      const match = options.find((o) => o.product.toLowerCase() === keep.toLowerCase());
      product.value = match ? match.product : (options[0]?.product ?? "");
    };
    const refresh = () => {
      const sources = sourcesFor(d.lots, others, product.value, when());
      const q = num(qty);
      if (!touched) {
        alloc.clear();
        if (Number.isInteger(q) && q > 0) for (const dr of allocate(d.lots, others, product.value, q, when()).draws) alloc.set(dr.lot.id, dr.quantity);
      }
      oldest.toggleClass("is-hidden", !touched);
      // The split, one row per purchase still holding some.
      list.empty();
      inputs.clear();
      const total = toPence(received.value) ?? 0;
      const fee = toPence(fees.value) ?? 0;
      const draws = sources.map((src) => ({ lot: src.lot, quantity: alloc.get(src.lot.id) ?? 0 }));
      const sum = draws.reduce((t, x) => t + (Number.isFinite(x.quantity) ? x.quantity : 0), 0);
      // Only a split that adds up gets figures: shared over the wrong number of items, they'd mislead.
      const fits = Number.isInteger(q) && q > 0 && sum === q;
      const pv = previewSale(fits ? draws : [], total, fee, others);
      for (const src of sources) {
        const l = src.lot;
        const row = list.createDiv({ cls: [C("entry"), C("sale-part")] });
        const m = row.createDiv({ cls: C("grow") });
        m.createDiv({ cls: C("entry-what"), text: `${niceDate(l.date, today)} · ${src.left} left` });
        m.createDiv({ cls: C("muted"), text: [`${cur(Math.round(l.pricePaidTotal / l.quantity))} each`, l.dealer, l.cgtExempt ? "CGT exempt" : "CGT applies", l.cgtGuessed ? "a guess" : ""].filter(Boolean).join(" · ") });
        const part = pv.parts.find((p) => p.lot.id === l.id);
        if (part) m.createDiv({ cls: part.gain < 0 ? "is-over" : C("good"), text: `Gets ${cur(part.proceeds)} for ${part.quantity}, cost ${cur(part.cost)}: ${signed(part.gain)}${part.exempt ? " (exempt)" : ""}` });
        const box = row.createDiv({ cls: C("sale-take") });
        const i = box.createEl("input", { attr: { type: "number", min: "0", max: String(src.left), step: "1", "aria-label": `Items from the purchase of ${niceDate(l.date, today)}` } });
        i.value = String(alloc.get(l.id) ?? 0);
        i.addEventListener("change", () => {
          touched = true;
          const v = num(i);
          alloc.set(l.id, Number.isFinite(v) ? v : 0);
          refresh();
        });
        inputs.set(l.id, i);
      }
      if (!sources.length) list.createDiv({ cls: C("muted"), text: product.value ? "None of this left on that date." : "Nothing held on that date." });
      // Said as you go, and again (in red) if you try to save.
      allocError.setText(Number.isInteger(q) && q > 0 && sum !== q ? `These add up to ${sum}; the sale is ${q}.` : "");
      totals.empty();
      if (pv.parts.length && total) {
        totals.createDiv({ cls: pv.gain < 0 ? "is-over" : C("good"), text: `${pv.gain < 0 ? "Loss" : "Gain"} on this sale: ${signed(pv.gain)}` });
        const exempt = pv.gain - pv.chargeable;
        if (pv.parts.some((p) => p.exempt) && pv.parts.some((p) => !p.exempt)) totals.createDiv({ cls: C("muted"), text: `${signed(pv.chargeable)} on items CGT applies to, ${signed(exempt)} on exempt ones.` });
        else totals.createDiv({ cls: C("muted"), text: pv.parts[0].exempt ? "All on items exempt from CGT." : "All on items CGT applies to." });
      }
      // Paid into: like a purchase, logged from the day the Ledger began.
      const before = !!start && when() < start;
      if (!intoTouched) into.value = before || !everyday ? "" : everyday.name;
      intoHint.setText(into.value ? `Logs a move of what you received from Metals into ${into.value}.` : before ? `Sold before the Ledger began (${niceDate(start, today)}), so no payment is logged.` : "Not logged: no account changes.");
    };

    date.addEventListener("input", () => (fillProducts(), refresh()));
    product.addEventListener("change", () => ((touched = false), refresh()));
    for (const i of [qty, received, fees]) i.addEventListener("input", refresh);
    into.addEventListener("change", refresh);
    fillProducts();
    refresh();

    const fieldsByKey: Partial<Record<string, HTMLElement>> = { date, product, quantity: qty, proceedsTotal: received, paidInto: into, parts: list };
    const clear = () => {
      Array.from(el.querySelectorAll(".is-wrong")).forEach((e) => e.removeClass("is-wrong"));
      Array.from(el.querySelectorAll(`.${C("form")} .${C("field-error")}, .${C("sale-take")} .${C("field-error")}`)).forEach((e) => e.remove());
      Array.from(el.querySelectorAll(`.${C("has-error")}`)).forEach((f) => f.removeClass(C("has-error")));
    };
    const show = (p: Problems, partIds: string[] = []) => {
      clear();
      const loose: string[] = [];
      let first: HTMLElement | null = null;
      for (const [k, why] of Object.entries(p)) {
        if (!why) continue;
        // A part's problem ("1.quantity") goes by that purchase's box; its date by the date.
        const m = /^(\d+)\.(\w+)$/.exec(k);
        const at = m ? (m[2] === "date" ? date : inputs.get(partIds[Number(m[1])] ?? "")) : fieldsByKey[k];
        if (!at) {
          loose.push(why);
          continue;
        }
        at.addClass("is-wrong");
        (at.parentElement ?? at).createDiv({ cls: C("field-error"), text: why });
        at.closest(`.${C("form")}`)?.addClass(C("has-error"));
        first = first ?? at;
      }
      first?.focus();
      if (loose.length) new Notice(loose.join(" "));
    };
    for (const i of [date, qty, received, fees]) i.addEventListener("input", () => clear());

    this.foot(
      {
        text: "Save",
        act: async () => {
          const p: Problems = {};
          const q = num(qty);
          const sources = sourcesFor(d.lots, others, product.value, when());
          const held = sources.reduce((t, x) => t + x.left, 0);
          if (!isISO(date.value)) p.date = "Give the date it was sold.";
          else if (date.value > today) p.date = "That's in the future.";
          if (!product.value) p.product = "Nothing held to sell on that date.";
          if (!Number.isInteger(q) || q < 1) p.quantity = "A whole number, 1 or more.";
          else if (q > held) p.quantity = `Only ${held} held on that date.`;
          const total = received.value.trim() ? toPence(received.value) : null;
          if (total === null || total < 0) p.proceedsTotal = received.value.trim() ? "That isn't an amount." : "What reached you, after fees.";
          const fee = fees.value.trim() ? toPence(fees.value) : 0;
          if (fee === null || fee < 0) p.fees = "0, or the fees taken.";
          const draws = sources.map((src) => ({ lot: src.lot, quantity: alloc.get(src.lot.id) ?? 0 })).filter((x) => x.quantity !== 0);
          for (const dr of draws) if (!Number.isInteger(dr.quantity) || dr.quantity < 0) p[`x.${dr.lot.id}`] = "A whole number.";
          const sum = draws.reduce((t, x) => t + x.quantity, 0);
          if (!p.quantity && sum !== q) p.parts = `These add up to ${sum}; the sale is ${q}.`;
          if (Object.keys(p).length) {
            const bad = Object.keys(p).filter((k) => k.startsWith("x."));
            for (const k of bad) {
              p[`${draws.findIndex((x) => `x.${x.lot.id}` === k)}.quantity`] = p[k];
              delete p[k];
            }
            if (p.parts) allocError.setText(p.parts);
            show(p, draws.map((x) => x.lot.id));
            return false;
          }
          const pv = previewSale(draws, total!, fee!, others);
          try {
            await store.addSale({ date: date.value, buyer: buyer.value.trim(), notes: notes.value.trim() }, pv.parts.map((x) => ({ lotId: x.lot.id, quantity: x.quantity, proceedsTotal: x.proceeds, fees: x.fees })), { paidInto: into.value || null, replacing: s?.sale }, today);
          } catch (e) {
            if (e instanceof MetalProblems) return show(e.problems, pv.parts.map((x) => x.lot.id)), false;
            throw e;
          }
          return true;
        },
      },
      s ? { text: "Delete", ask: `Delete this sale of ${s.quantity} ${s.product}?${s.payment ? " The move its money came in by goes too." : ""}`, act: () => store.deleteSale(s.sale) } : undefined,
    );
    // One tap for the common case: selling all of a product.
    if (!s) {
      const quick = el.createDiv({ cls: C("chips") });
      quick.setAttr("aria-label", "Sell everything held of this product");
      chip(quick, "Sell all of it", false, () => {
        const held = sourcesFor(d.lots, others, product.value, when()).reduce((t, x) => t + x.left, 0);
        qty.value = String(held);
        touched = false;
        refresh();
      });
      this.contentEl.insertBefore(quick, card);
    }
  }
}
