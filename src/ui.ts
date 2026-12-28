// Small pieces every Ledger window draws: buttons, chips, fields, and meters that always say their
// figure as well as showing it.

import { App, Modal, Notice, setIcon } from "obsidian";
import { Account, GROUPS } from "./ledger";
import { Category, mainOf, same } from "./table";
import { toPence } from "./money";
import { MoreItem, moreBtn } from "./bar";

export const C = (s: string): string => `brewin-ledger-${s}`;

export function button(parent: HTMLElement, text: string, opts: { icon?: string; cta?: boolean; cls?: string; label?: string; on?: () => void } = {}): HTMLButtonElement {
  const b = parent.createEl("button", { cls: [C("btn"), ...(opts.cta ? ["mod-cta"] : []), ...(opts.cls ? [opts.cls] : [])] });
  b.type = "button";
  if (opts.icon) setIcon(b.createSpan({ cls: C("btn-icon") }), opts.icon);
  if (text) b.createSpan({ text });
  if (opts.label) b.setAttr("aria-label", opts.label);
  if (opts.on) b.addEventListener("click", opts.on);
  return b;
}
export function iconButton(parent: HTMLElement, icon: string, label: string, on: () => void, cls = ""): HTMLButtonElement {
  const b = parent.createEl("button", { cls: ["clickable-icon", C("icon-btn"), ...(cls ? [cls] : [])] });
  b.type = "button";
  b.setAttr("aria-label", label);
  setIcon(b, icon);
  b.addEventListener("click", on);
  return b;
}
export function chip(parent: HTMLElement, text: string, on: boolean, act: () => void, cls = ""): HTMLButtonElement {
  const b = parent.createEl("button", { cls: [C("chip"), ...(on ? ["is-on"] : []), ...(cls ? [cls] : [])], text });
  b.type = "button";
  b.setAttr("aria-pressed", on ? "true" : "false");
  b.addEventListener("click", act);
  return b;
}
/** One of a few: a row of buttons, one pressed. */
export function segments<T extends string>(parent: HTMLElement, label: string, opts: [T, string][], value: T, set: (v: T) => void): HTMLElement {
  const g = parent.createDiv({ cls: C("seg") });
  g.setAttr("role", "group");
  g.setAttr("aria-label", label);
  for (const [v, text] of opts) {
    const b = g.createEl("button", { cls: [C("seg-btn"), ...(v === value ? ["is-active"] : [])], text });
    b.type = "button";
    b.setAttr("aria-pressed", v === value ? "true" : "false");
    b.addEventListener("click", () => {
      for (const x of Array.from(g.children)) {
        x.toggleClass("is-active", x === b);
        x.setAttribute("aria-pressed", x === b ? "true" : "false");
      }
      set(v);
    });
  }
  return g;
}
/** Makes a non-button element work like one: focusable, Enter and Space. */
export function tappable(el: HTMLElement, label: string, act: () => void): void {
  el.addClass(C("tap"));
  el.setAttr("role", "button");
  el.setAttr("tabindex", "0");
  el.setAttr("aria-label", label);
  el.addEventListener("click", act);
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    act();
  });
}

/** A bar for spent of budget, or saved of target. Over the limit it changes colour, and the text says so too. */
export function meter(parent: HTMLElement, pct: number, label: string, state: "ok" | "near" | "over" = "ok"): void {
  const t = parent.createDiv({ cls: C("meter") });
  t.setAttr("role", "progressbar");
  t.setAttr("aria-label", label);
  t.setAttr("aria-valuemin", "0");
  t.setAttr("aria-valuemax", "100");
  t.setAttr("aria-valuenow", String(Math.round(Math.max(0, Math.min(100, pct)))));
  t.createDiv({ cls: [C("meter-fill"), `is-${state}`] }).style.width = `${Math.max(0, Math.min(100, pct))}%`;
}

// ── Fields ──────────────────────────────────────────────────────────────────

export function field(parent: HTMLElement, label: string, cls = ""): HTMLElement {
  const f = parent.createEl("label", { cls: [C("field"), ...(cls ? [cls] : [])] });
  f.createSpan({ cls: C("field-label"), text: label });
  return f;
}
export function textField(parent: HTMLElement, label: string, value: string, opts: { placeholder?: string; money?: boolean; type?: "date" | "month"; cls?: string } = {}): HTMLInputElement {
  const i = field(parent, label, opts.cls).createEl("input", { attr: { type: opts.type ?? "text", ...(opts.money ? { inputmode: "decimal" } : {}), ...(opts.placeholder ? { placeholder: opts.placeholder } : {}), autocomplete: "off" } });
  i.value = value;
  return i;
}
export function selectField(parent: HTMLElement, label: string, opts: [string, string][], value: string, cls = ""): HTMLSelectElement {
  const s = field(parent, label, cls).createEl("select", { cls: "dropdown" });
  for (const [v, text] of opts) s.createEl("option", { value: v, text });
  // A value the list doesn't have (a category since removed) is kept rather than swapped for the first.
  if (value && !opts.some(([v]) => v === value)) s.createEl("option", { value, text: value });
  s.value = value;
  return s;
}
export function checkField(parent: HTMLElement, label: string, value: boolean, hint = ""): HTMLInputElement {
  const f = parent.createEl("label", { cls: C("check") });
  const i = f.createEl("input", { attr: { type: "checkbox" } });
  i.checked = value;
  const t = f.createDiv();
  t.createDiv({ text: label });
  if (hint) t.createDiv({ cls: C("muted"), text: hint });
  return i;
}

/** A pot says whose it is, wherever it's listed on its own. */
export const potLabel = (a: Account): string => (a.potOf ? `${a.name} · ${a.potOf}` : a.name);

/** Accounts to pick from: the everyday ones first, each followed by its pots, closed ones left out. */
export function accountOptions(list: Account[], keep = ""): [string, string][] {
  const rank = (a: Account) => {
    const g = GROUPS.indexOf(a.group);
    return (a.owner === "other" ? 100 : 0) + (a.spendable ? 0 : 50) + (g < 0 ? 40 : g);
  };
  const top = (a: Account) => (a.potOf && list.find((x) => same(x.name, a.potOf ?? ""))) || a;
  return list
    .filter((a) => !a.closed || same(a.name, keep))
    .sort((a, b) => rank(top(a)) - rank(top(b)) || top(a).name.localeCompare(top(b).name) || Number(!!a.potOf) - Number(!!b.potOf) || a.name.localeCompare(b.name))
    .map((a) => [a.name, potLabel(a)]);
}
/** Main categories, each followed by its subcategories (the listed ones and any already used). */
export function categoryOptions(cats: Category[], kind: "spending" | "income", used: string[]): [string, string][] {
  const out: [string, string][] = [["", "No category"]];
  for (const c of cats.filter((x) => x.kind === kind)) {
    out.push([c.name, c.name]);
    const subs = [...c.subs];
    for (const u of used) {
      const sub = same(mainOf(u), c.name) ? u.slice(u.indexOf("/") + 1).trim() : "";
      if (u.includes("/") && sub && !subs.some((s) => same(s, sub))) subs.push(sub);
    }
    for (const s of subs) out.push([`${c.name} / ${s}`, `${c.name} / ${s}`]);
  }
  return out;
}

// ── Windows ─────────────────────────────────────────────────────────────────

const openWindows = new Set<LedgerModal>();
/** Closes every Ledger window, figures and all: for when it locks. */
export const closeWindows = (): void => [...openWindows].forEach((w) => w.close());

export class LedgerModal extends Modal {
  constructor(app: App, title: string, cls = "") {
    super(app);
    openWindows.add(this);
    this.modalEl.addClass(C("window"));
    if (cls) this.modalEl.addClass(C(cls));
    this.titleEl.setText(title);
    // Once per window: one that redraws itself has a new Save button each time, and only that one counts.
    this.contentEl.addEventListener("keydown", (e) => {
      // By tag rather than instanceof: the window may be a pop-out, with its own HTMLInputElement.
      const t = e.target as HTMLInputElement | null;
      if (!this.go || e.key !== "Enter" || e.isComposing || t?.tagName !== "INPUT" || t.type === "checkbox") return;
      e.preventDefault();
      this.go.click();
    });
  }
  private go: HTMLButtonElement | null = null;
  onClose(): void {
    openWindows.delete(this);
    this.contentEl.empty();
  }
  /** The buttons at the bottom: ⋯ and anything destructive on the left, Save on the right. */
  protected foot(save: { text: string; act: () => Promise<boolean | void> }, del?: { text: string; act: () => Promise<void>; ask?: string }, more: MoreItem[] = []): HTMLElement {
    const foot = this.contentEl.createDiv({ cls: C("foot") });
    if (more.length) moreBtn(foot, "More", () => more, C("foot-more"));
    if (del) button(foot, del.text, { icon: "trash-2", cls: C("danger"), on: () => void (del.ask ? sure(this.app, del.ask).then((yes) => (yes ? this.run(del.act) : undefined)) : this.run(del.act)) });
    foot.createDiv({ cls: C("grow") });
    this.go = button(foot, save.text, { cta: true, cls: C("save"), on: () => void this.run(save.act) });
    return foot;
  }
  private busy = false;
  /** Runs once at a time and closes unless it returns false, so a double tap can't log something twice. */
  protected async run(act: () => Promise<boolean | void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      if ((await act()) !== false) this.close();
    } catch (e) {
      new Notice((e as Error).message);
    } finally {
      this.busy = false;
    }
  }
}

/** An amount from a field, or null after saying what's wrong. */
export function readMoney(i: HTMLInputElement, what = "an amount", allowEmpty = false): number | null {
  const v = toPence(i.value);
  if (v !== null || (allowEmpty && !i.value.trim())) return v;
  new Notice(`That isn't ${what}. Try something like 12.50.`);
  i.focus();
  return null;
}

/** Asks before something is deleted. True: go ahead. */
export function sure(app: App, question: string, detail = "You can undo it from the Ledger's ⋯ menu.", yes = "Delete"): Promise<boolean> {
  return new Promise((done) => new SureModal(app, question, detail, yes, done).open());
}
class SureModal extends LedgerModal {
  private answered = false;
  constructor(app: App, question: string, private detail: string, private yes: string, private done: (yes: boolean) => void) {
    super(app, question);
  }
  onOpen(): void {
    this.contentEl.createDiv({ cls: C("muted"), text: this.detail });
    const foot = this.contentEl.createDiv({ cls: C("foot") });
    foot.createDiv({ cls: C("grow") });
    button(foot, "Cancel", { on: () => this.close() });
    const go = button(foot, this.yes, { icon: "trash-2", cls: C("danger"), on: () => {
      this.answered = true;
      this.close();
    } });
    window.setTimeout(() => go.focus(), 50);
  }
  onClose(): void {
    super.onClose();
    this.done(this.answered);
  }
}
