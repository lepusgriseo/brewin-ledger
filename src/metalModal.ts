// A purchase of precious metal: one lot. The fields run in the order an invoice reads, top to bottom.
// A preset fills the product's details and leaves every field editable. As you type it works out the
// fine weight and the price per troy ounce of pure metal, which shows a mistyped figure before it's saved.

import { App, FuzzySuggestModal, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { FORMS, Form, Lot, METALS, Metal, MetalProblems, Problems, TROY_OUNCE_GRAMS, WeightUnit, cgtGuess, disposalsOf, fineOzt, meltValue, premium } from "./metals";
import { Preset, allPresets, matchPresets } from "./metalPresets";
import { money, plainMoney, toPence } from "./money";
import { isISO, niceDate, todayISO } from "./dates";
import { ReceiptBox } from "./receiptUi";
import { Account, balance } from "./ledger";
import type { Row } from "./table";
import { C, LedgerModal, accountOptions, button, checkField, chip, field, selectField, textField } from "./ui";

const FORM_LABEL: Record<Form, string> = { coin: "Coin", bar: "Bar", round: "Round", scrap: "Scrap", jewellery: "Jewellery" };
const METAL_LABEL: Record<Metal, string> = { gold: "Gold", silver: "Silver", platinum: "Platinum", palladium: "Palladium" };
/** Common finenesses, as quick picks: 24 carat, fine silver, 22 carat, sterling. */
const FINENESS: [string, string][] = [["0.9999", "0.9999"], ["0.999", "0.999"], ["0.9167", "0.9167 (22ct)"], ["0.925", "0.925 (sterling)"]];

/** Where a lot's payment can come from: your own open accounts, not the Metals account itself. */
export const payers = (accounts: Account[]): Account[] => accounts.filter((a) => !a.closed && !a.metals && a.owner !== "other" && !a.typed);

/** The account money comes and goes by, as a first guess: the spending account with the most in it. */
export const everydayAccount = (accounts: Account[], rows: Row[], today: string): Account | undefined =>
  payers(accounts).filter((a) => a.spendable).sort((a, b) => (balance(b, rows, today) ?? 0) - (balance(a, rows, today) ?? 0))[0];

/** The day the Ledger began: the first account's starting balance. Lots bought before it log no payment. */
export const ledgerStart = (accounts: Account[]): string | null => accounts.filter((a) => a.owner === "me" && a.openingDate).map((a) => a.openingDate!).sort()[0] ?? null;

export class MetalLotModal extends LedgerModal {
  private files: ReceiptBox;
  private named = { date: todayISO(), what: "Metal invoice", amount: 0 };
  constructor(app: App, private plugin: BrewinLedgerPlugin, private lot: Lot | null = null) {
    super(app, lot ? lot.product : "Add a metal purchase", "entry-window");
    this.files = new ReceiptBox(plugin, this.contentEl, () => this.named, lot?.invoices ?? []);
  }
  onClose(): void {
    super.onClose();
    this.files.close();
  }
  onOpen(): void {
    const { store, settings } = this.plugin;
    const d = store.data();
    const l = this.lot;
    const today = todayISO();
    const cur = (p: number) => money(p, settings.currency);
    const el = this.contentEl;
    const sales = l ? disposalsOf(l, d.disposals) : [];
    if (sales.length) {
      el.createDiv({ cls: C("callout"), text: `${sales.length} sale${sales.length === 1 ? " draws" : "s draw"} from this lot (${sales.map((s) => `${s.quantity} on ${niceDate(s.date, today)}`).join(", ")}). Changing its quantity, price or date changes the gain on ${sales.length === 1 ? "it" : "them"}. It can't hold fewer than were sold.` });
    }
    const recent = (k: "dealer" | "storage") => [...new Set([...d.lots].sort((a, b) => b.date.localeCompare(a.date)).map((x) => x[k]).filter(Boolean))].slice(0, 3);
    const ideas = (parent: HTMLElement, input: HTMLInputElement, list: string[]) => {
      const box = parent.createDiv({ cls: C("chips") });
      const draw = () => {
        box.empty();
        for (const v of list) if (v.toLowerCase() !== input.value.trim().toLowerCase()) chip(box, v, false, () => ((input.value = v), input.dispatchEvent(new Event("input")), draw()));
      };
      input.addEventListener("input", draw);
      draw();
    };

    const form = el.createDiv({ cls: C("form") });
    const date = textField(form, "Date bought", l?.date ?? today, { type: "date" });
    const dealer = textField(form, "Dealer", l?.dealer ?? "", { placeholder: "Who you bought it from" });
    const metal = selectField(form, "Metal", METALS.map((m) => [m, METAL_LABEL[m]]), l?.metal ?? "gold");
    const shape = selectField(form, "Form", FORMS.map((f) => [f, FORM_LABEL[f]]), l?.form ?? "coin");
    ideas(el, dealer, recent("dealer"));

    const prod = el.createDiv({ cls: C("form") });
    const product = textField(prod, "Product", l?.product ?? "", { placeholder: "e.g. Gold Britannia 1oz" });
    const year = textField(prod, "Year (optional)", l?.year ? String(l.year) : "", { placeholder: "Mint year" });
    year.inputMode = "numeric";
    const presetBox = el.createDiv({ cls: C("chips") });
    presetBox.setAttr("aria-label", "Presets");

    const sizes = el.createDiv({ cls: C("form") });
    const qty = textField(sizes, "Quantity", l ? String(l.quantity) : "1");
    qty.inputMode = "numeric";
    const weight = textField(sizes, "Weight of one", l ? String(l.grossWeight) : "", { money: true, placeholder: "As minted" });
    const unit = selectField(sizes, "Unit", [["g", "grams"], ["ozt", "troy oz"]], l?.weightUnit ?? "g");
    const fine = textField(sizes, "Fineness", l ? String(l.fineness) : "", { money: true, placeholder: "0 to 1, e.g. 0.9999" });
    const fineBox = el.createDiv({ cls: C("chips") });
    fineBox.setAttr("aria-label", "Common finenesses");
    for (const [v, t] of FINENESS) chip(fineBox, t, false, () => ((fine.value = v), fine.dispatchEvent(new Event("input"))));

    const pay = el.createDiv({ cls: C("form") });
    const paid = textField(pay, "Total paid", l ? plainMoney(l.pricePaidTotal) : "", { money: true, placeholder: "All in: what left your account" });
    const vat = textField(pay, "VAT within it", l ? plainMoney(l.vatPaid) : "", { money: true, placeholder: "0.00" });
    const vatBox = el.createDiv({ cls: C("chips") });

    // The tax fields: said once, here, and nowhere else.
    el.createDiv({ cls: C("muted"), text: "Recorded for your records — not tax advice. Check with HMRC or an accountant." });
    const cgt = checkField(el, "Outside Capital Gains Tax", l?.cgtExempt ?? false, "");
    const cgtHint = (cgt.nextElementSibling as HTMLElement).createDiv({ cls: C("muted") });
    // Set by you once you tick or untick it; until then a guess (from the name) or the preset's value.
    let cgtFrom: "you" | "guess" | "preset" = l ? (l.cgtGuessed ? "guess" : "you") : "guess";
    let presetName = "";

    const more = el.createDiv({ cls: C("form") });
    const storage = textField(more, "Kept at", l?.storage ?? "", { placeholder: "Where it is" });
    const ref = textField(more, "Order ref (optional)", l?.orderRef ?? "");
    const serial = textField(more, "Serial (optional)", l?.serial ?? "", { placeholder: "Bars" });
    ideas(el, storage, recent("storage"));
    const notes = field(el, "Notes (optional)").createEl("textarea", { attr: { rows: "2" } });
    notes.value = l?.notes ?? "";
    this.files.draw(el);

    // Paid from: a move into the Metals account, so the purchase isn't counted as spending.
    const who = payers(d.accounts);
    const start = ledgerStart(d.accounts);
    const paidRow = l?.payment ? d.rows.find((r) => r.id === l.payment) : undefined;
    const everyday = everydayAccount(d.accounts, d.rows, today);
    const from = selectField(el, "Paid from", [["", "Not logged"], ...accountOptions(who, paidRow?.account ?? "")], l ? (paidRow?.account ?? "") : "");
    const fromHint = el.createDiv({ cls: C("muted") });
    let fromTouched = !!l;
    const metalsName = d.accounts.find((a) => a.metals && !a.closed)?.name ?? "Metals";
    from.addEventListener("change", () => (fromTouched = true));

    // The check as you type: fine weight, and what was paid per troy ounce of pure metal.
    const check = el.createDiv({ cls: C("card") });
    check.createDiv({ cls: C("card-title"), text: "Check" });
    const lines = check.createDiv();
    const spot = textField(check, "Spot price that day, per troy oz (optional)", l?.spotAtPurchase ? plainMoney(l.spotAtPurchase) : "", { money: true, placeholder: "For the premium paid" });

    const num = (i: HTMLInputElement) => (i.value.trim() ? Number(i.value.trim()) : NaN);
    const refresh = () => {
      const q = num(qty);
      const w = num(weight);
      const f = num(fine);
      const total = toPence(paid.value);
      this.named = { date: isISO(date.value) ? date.value : today, what: `${product.value.trim() || "Metal"} invoice`, amount: total ?? 0 };
      lines.empty();
      const ok = Number.isInteger(q) && q >= 1 && w > 0 && f > 0 && f <= 1;
      if (!ok) lines.createDiv({ cls: C("muted"), text: "Fill in the quantity, weight and fineness to see the fine weight." });
      else {
        const oz = fineOzt({ grossWeight: w, weightUnit: unit.value as WeightUnit, fineness: f }, q);
        const m = METAL_LABEL[metal.value as Metal].toLowerCase();
        lines.createDiv({ text: `Fine weight: ${oz.toFixed(4)} troy oz (${(oz * TROY_OUNCE_GRAMS).toFixed(2)} g) of ${m}.` });
        if (total) lines.createDiv({ text: `You paid ${cur(Math.round(total / oz))} per troy ounce of pure ${m}.` });
        const s = toPence(spot.value);
        if (total && s) {
          const melt = meltValue(oz, s);
          const pr = premium(total, melt);
          lines.createDiv({ text: `Worth ${cur(melt)} as metal that day: ${pr === null ? "" : `${(pr * 100).toFixed(1)}% ${pr >= 0 ? "over" : "under"} it.`}`, cls: pr !== null && Math.abs(pr) > 0.5 ? "is-over" : "" });
          if (pr !== null && Math.abs(pr) > 0.5) lines.createDiv({ cls: C("muted"), text: "That's a long way from the metal's worth: check the weight, unit, fineness and total." });
        }
      }
      // VAT: none on investment gold; silver, platinum and palladium usually carry it at the standard rate.
      vatBox.empty();
      if (metal.value !== "gold" && total) {
        const v = Math.round(total / 6);
        if (toPence(vat.value) !== v) chip(vatBox, `VAT at 20%: ${cur(v)}`, false, () => ((vat.value = plainMoney(v)), refresh()));
      }
      // Capital Gains Tax: a guess from the name until you set it, and it says which it is.
      if (cgtFrom === "guess") {
        const g = cgtGuess(product.value, shape.value as Form);
        cgt.checked = g.exempt;
        cgtHint.setText(product.value.trim() ? `A guess: ${g.why}. Tick or untick it to set it yourself.` : "");
      } else if (cgtFrom === "preset") cgtHint.setText(`From the preset ${presetName}. Tick or untick it to set it yourself.`);
      else cgtHint.setText("Set by you.");
      // Paid from: bought since the Ledger began, it was paid from an account; before, it's history.
      const when = isISO(date.value) ? date.value : today;
      const before = !!start && when < start;
      if (!fromTouched) from.value = before || !everyday ? "" : everyday.name;
      fromHint.setText(from.value ? `Logs a move of the total from ${from.value} into ${metalsName}, so it isn't counted as spending.` : before ? `Bought before the Ledger began (${niceDate(start, today)}), so no payment is logged.` : "Not logged: no account changes.");
    };
    const drawPresets = () => {
      presetBox.empty();
      for (const p of matchPresets(allPresets(store.data().presets), product.value)) {
        if (p.product.toLowerCase() === product.value.trim().toLowerCase()) continue;
        chip(presetBox, p.own ? `★ ${p.product}` : p.product, false, () => usePreset(p));
      }
    };
    const usePreset = (p: Preset) => {
      product.value = p.product;
      metal.value = p.metal;
      shape.value = p.form;
      weight.value = String(p.weight);
      unit.value = p.unit;
      fine.value = String(p.fineness);
      cgt.checked = p.cgtExempt;
      cgtFrom = "preset";
      presetName = p.product;
      for (const i of [product, weight, fine]) clearError(i);
      // Picked: no more suggestions until the name is typed again.
      presetBox.empty();
      refresh();
      (qty.value === "1" && !l ? paid : qty).focus();
    };
    cgt.addEventListener("change", () => {
      cgtFrom = "you";
      refresh();
    });
    product.addEventListener("input", drawPresets);
    for (const i of [date, product, qty, weight, fine, paid, vat, spot]) i.addEventListener("input", refresh);
    for (const s of [metal, shape, unit, from]) s.addEventListener("change", refresh);
    refresh();
    button(el, "Save these details as a preset", { icon: "bookmark-plus", cls: C("link"), on: () => void savePreset() });

    // ── Saving ──
    const inputs: Partial<Record<string, HTMLElement>> = { date, metal, form: shape, product, year, quantity: qty, grossWeight: weight, weightUnit: unit, fineness: fine, pricePaidTotal: paid, vatPaid: vat, spotAtPurchase: spot, paidFrom: from };
    const clearError = (i: HTMLElement) => {
      i.removeClass("is-wrong");
      i.removeAttribute("aria-invalid");
      i.parentElement?.querySelector(`.${C("field-error")}`)?.remove();
      const f = i.closest(`.${C("form")}`);
      if (f && !f.querySelector(`.${C("field-error")}`)) f.removeClass(C("has-error"));
    };
    const show = (p: Problems) => {
      for (const i of Object.values(inputs)) if (i) clearError(i);
      let first: HTMLElement | null = null;
      for (const [k, why] of Object.entries(p)) {
        const i = inputs[k];
        if (!i || !why) continue;
        i.addClass("is-wrong");
        i.setAttr("aria-invalid", "true");
        i.parentElement?.createDiv({ cls: C("field-error"), text: why });
        i.closest(`.${C("form")}`)?.addClass(C("has-error"));
        first = first ?? i;
      }
      first?.focus();
      const loose = Object.entries(p).filter(([k]) => !inputs[k]).map(([, v]) => v);
      if (loose.length) new Notice(loose.join(" "));
    };
    for (const i of Object.values(inputs)) i?.addEventListener("input", () => clearError(i));
    /** What's typed, as a lot; problems with what can't even be read as a number. */
    const read = (): { next: Omit<Lot, "path" | "id" | "payment">; p: Problems } => {
      const p: Problems = {};
      const money = (i: HTMLInputElement, k: string, empty: number | null) => {
        if (!i.value.trim()) return empty;
        const v = toPence(i.value);
        if (v === null) p[k] = "That isn't an amount.";
        return v ?? NaN;
      };
      const next: Omit<Lot, "path" | "id" | "payment"> = {
        date: date.value,
        metal: metal.value as Metal,
        form: shape.value as Form,
        product: product.value.trim(),
        year: year.value.trim() ? num(year) : null,
        quantity: num(qty),
        grossWeight: num(weight),
        weightUnit: unit.value as WeightUnit,
        fineness: num(fine),
        pricePaidTotal: money(paid, "pricePaidTotal", NaN)!,
        currency: l?.currency ?? "GBP",
        vatPaid: money(vat, "vatPaid", 0)!,
        spotAtPurchase: money(spot, "spotAtPurchase", null),
        dealer: dealer.value.trim(),
        orderRef: ref.value.trim(),
        serial: serial.value.trim(),
        storage: storage.value.trim(),
        cgtExempt: cgt.checked,
        cgtGuessed: cgtFrom === "guess",
        notes: notes.value.trim(),
        invoices: this.files.kept,
      };
      return { next, p };
    };
    const savePreset = async () => {
      const { next } = read();
      const p: Problems = {};
      if (!next.product) p.product = "Name the product first.";
      if (!(next.grossWeight > 0)) p.grossWeight = "More than 0.";
      if (!(next.fineness > 0 && next.fineness <= 1)) p.fineness = "Between 0 and 1, such as 0.9999 or 0.9167.";
      if (Object.keys(p).length) return show(p);
      try {
        await store.savePreset({ product: next.product, metal: next.metal, form: next.form, weight: next.grossWeight, unit: next.weightUnit, fineness: next.fineness, cgtExempt: next.cgtExempt, own: true });
        new Notice(`Saved ${next.product} as a preset.`);
      } catch (e) {
        new Notice((e as Error).message);
      }
    };

    this.foot(
      {
        text: "Save",
        act: async () => {
          await this.files.ready();
          const { next, p } = read();
          if (Object.keys(p).length) return show(p), false;
          try {
            if (l) await store.updateLot(l, next, { files: this.files.fresh, paidFrom: from.value || null });
            else await store.addLot(next, { files: this.files.fresh, paidFrom: from.value || null });
          } catch (e) {
            if (e instanceof MetalProblems) return show(e.problems), false;
            throw e;
          }
          return true;
        },
      },
      l ? { text: "Delete", ask: sales.length ? undefined : `Delete ${l.product}?${l.payment ? " The move that paid for it goes too." : ""}`, act: () => store.deleteLot(l) } : undefined,
    );
  }
}

/** Picks a lot to change, newest first, until the Metals tab lists them. */
export class LotPicker extends FuzzySuggestModal<Lot> {
  constructor(app: App, private plugin: BrewinLedgerPlugin) {
    super(app);
    this.setPlaceholder("Which purchase?");
    this.emptyStateText = "No metal purchases yet.";
  }
  getItems(): Lot[] {
    return [...this.plugin.store.data().lots].sort((a, b) => b.date.localeCompare(a.date) || a.product.localeCompare(b.product));
  }
  getItemText(l: Lot): string {
    return `${l.date} · ${l.product} × ${l.quantity} · ${plainMoney(l.pricePaidTotal)}`;
  }
  onChooseItem(l: Lot): void {
    new MetalLotModal(this.app, this.plugin, l).open();
  }
}
