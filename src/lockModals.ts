// The password windows: turning encryption on and off, unlocking, changing either secret, adding an
// entry while locked, and putting right a line that can't be read once notes can't be edited by hand.

import { App, Notice } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { Way, codeEnds, isDamaged, newCode, passwordProblem } from "./crypto";
import { Prefill } from "./entryModal";
import { Problem } from "./table";
import { newId } from "./store";
import { money, plainMoney, toPence } from "./money";
import { addDays, isISO, todayISO } from "./dates";
import { ReceiptBox } from "./receiptUi";
import { C, LedgerModal, button, checkField, chip, field, iconButton, readMoney, segments, textField } from "./ui";

/** What a locked Ledger shows, in its tab and in notes: nothing but the way in. */
export function drawLocked(parent: HTMLElement, plugin: BrewinLedgerPlugin, big = false): void {
  const missing = plugin.store.mode === "nokey";
  const row = big ? parent : parent.createDiv({ cls: [C("card-head"), C("locked")] });
  const words = row.createDiv({ cls: C("grow") });
  words.createDiv({ cls: C("card-title"), text: missing ? "The Ledger's key isn't here" : big ? "The Ledger is locked" : "Ledger locked" });
  if (missing) {
    words.createDiv({ cls: C("muted"), text: "Its notes are encrypted, and Key.md, which opens them, is missing or damaged. If you've just turned this on elsewhere, wait for Sync. Otherwise put Key.md back from a backup." });
    return;
  }
  const acts = big ? row.createDiv({ cls: [C("chips"), C("lock-acts")] }) : row;
  button(acts, "Unlock", { icon: "lock-open", cta: big, label: "Unlock the Ledger", on: () => new UnlockModal(plugin.app, plugin).open() });
  button(acts, "Add", { icon: "plus", label: "Add to the ledger", on: () => plugin.quickAdd() });
}

/** A password box with a button to see what's typed. */
function secretField(parent: HTMLElement, label: string, fresh = false): HTMLInputElement {
  const f = field(parent, label);
  const row = f.createDiv({ cls: C("inline") });
  const i = row.createEl("input", { attr: { type: "password", autocomplete: fresh ? "new-password" : "current-password", autocapitalize: "off", autocorrect: "off", spellcheck: "false", "aria-label": label } });
  const eye = iconButton(row, "eye", "Show what's typed", () => {
    const show = i.type === "password";
    i.type = show ? "text" : "password";
    eye.setAttr("aria-pressed", show ? "true" : "false");
    i.focus();
  });
  eye.setAttr("aria-pressed", "false");
  return i;
}
/** The password, or the recovery code for when it's forgotten. */
function eitherSecret(el: HTMLElement, label = "Password"): { way: () => Way; input: () => HTMLInputElement } {
  let way: Way = "password";
  const holder = el.createDiv({ cls: C("list") });
  let input: HTMLInputElement;
  const draw = () => {
    holder.empty();
    if (way === "password") input = secretField(holder, label);
    else {
      input = textField(holder, "Recovery code", "", { placeholder: "0000-0000-…" });
      input.setAttr("autocapitalize", "characters");
    }
    button(holder, way === "password" ? "Use the recovery code" : "Use the password", { cls: C("link"), on: () => {
      way = way === "password" ? "recovery" : "password";
      draw();
      input.focus();
    } });
  };
  draw();
  return { way: () => way, input: () => input };
}
const wrong = (i: HTMLInputElement, way: Way): false => {
  new Notice(way === "password" ? "That isn't the password." : "That isn't the recovery code.");
  i.select();
  i.focus();
  return false;
};
function working(el: HTMLElement, text: string): void {
  el.empty();
  el.createDiv({ cls: C("muted"), text }).setAttr("role", "status");
}

export class UnlockModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin, private then?: () => void) {
    super(app, "Unlock the Ledger", "unlock-window");
  }
  onOpen(): void {
    const el = this.contentEl;
    const s = eitherSecret(el);
    const state = el.createDiv({ cls: C("muted") });
    state.setAttr("role", "status");
    this.foot({
      text: "Unlock",
      act: async () => {
        const way = s.way();
        if (!s.input().value) return s.input().focus(), false;
        state.setText("Unlocking…");
        let ok = false;
        try {
          ok = await this.plugin.store.unlock(s.input().value, way);
        } finally {
          state.setText("");
        }
        if (!ok) return wrong(s.input(), way);
        await this.plugin.opened();
        window.setTimeout(() => {
          if (way === "recovery") new NewPasswordModal(this.app, this.plugin, "You got in with the recovery code. Choose a new password if you've forgotten the old one.").open();
          else this.then?.();
        }, 0);
        return true;
      },
    });
    window.setTimeout(() => s.input().focus(), 50);
  }
}

/** Two boxes for a new password; gives it back once they agree and it's long enough. */
function newPasswordFields(el: HTMLElement): () => string | null {
  const a = secretField(el, "New password", true);
  const b = secretField(el, "The same again", true);
  return () => {
    const why = passwordProblem(a.value);
    if (why) return void new Notice(why), a.focus(), null;
    if (a.value.normalize("NFKC").trim() !== b.value.normalize("NFKC").trim()) return void new Notice("The two don't match."), b.focus(), null;
    return a.value;
  };
}
/** Shows a recovery code; gives true once its end has been typed back. */
function codeFields(el: HTMLElement, code: string): () => boolean {
  el.createDiv({ text: "This is your recovery code. It opens the Ledger if you forget the password, and it won't be shown again. Save it somewhere other than this vault, such as your password manager." });
  const box = el.createDiv({ cls: [C("callout"), C("code")], text: code });
  box.setAttr("aria-label", `Recovery code ${code.split("").join(" ")}`);
  button(el, "Copy", { icon: "copy", on: () => void navigator.clipboard.writeText(code).then(() => new Notice("Copied. Paste it somewhere safe.")) });
  const typed = textField(el, "Once it's saved, type its last 8 characters", "", { placeholder: "0000-0000" });
  typed.setAttr("autocapitalize", "characters");
  return () => codeEnds(code, typed.value) || (new Notice("That doesn't match the end of the code."), typed.focus(), false);
}

export class TurnOnModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin, private after: () => void) {
    super(app, "Encrypt the Ledger", "lock-window");
  }
  onOpen(): void {
    const el = this.contentEl;
    const list = el.createEl("ul", { cls: C("points") });
    for (const t of [
      "Its notes can be read only here, with your password. They can't be searched, edited by hand or used in Bases.",
      "If you lose both the password and the recovery code, the figures are gone. Nobody can get them back.",
      "Do this on one device only. Update the plugin on the others, let them sync, then unlock there.",
    ]) list.createEl("li", { text: t });
    const read = newPasswordFields(el);
    el.createDiv({ cls: C("muted"), text: "At least 12 characters. A few random words are easy to type and hard to guess." });
    this.foot({
      text: "Next",
      act: () => {
        const p = read();
        if (p) this.second(p);
        return Promise.resolve(false);
      },
    });
  }
  private second(password: string): void {
    const next = this.contentEl;
    next.empty();
    this.titleEl.setText("Save your recovery code");
    const code = newCode();
    const saved = codeFields(next, code);
    this.foot({
      text: "Encrypt my notes",
      act: async () => {
        if (!saved()) return false;
        working(next, "Encrypting… Keep Obsidian open.");
        try {
          await this.plugin.store.turnOn(password, code);
        } finally {
          this.after();
        }
        await this.plugin.opened();
        this.titleEl.setText("The Ledger is encrypted");
        next.empty();
        const list = next.createEl("ul", { cls: C("points") });
        for (const t of [
          `It locks after ${this.plugin.settings.lockAfter} minute${this.plugin.settings.lockAfter === 1 ? "" : "s"} unused, and when Obsidian closes.`,
          "Let this sync, then unlock it once on each of your other devices.",
          "Plain copies from before may remain in File recovery, in Sync's version history and in your own backups. Clear those yourself if they matter.",
        ]) list.createEl("li", { text: t });
        button(next.createDiv({ cls: C("foot") }), "Done", { cta: true, cls: C("save"), on: () => this.close() });
        return false;
      },
    });
  }
}

export class NewPasswordModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin, private why = "") {
    super(app, "Change the password", "lock-window");
  }
  onOpen(): void {
    const el = this.contentEl;
    if (this.why) el.createDiv({ cls: C("callout"), text: this.why });
    const s = eitherSecret(el, "Password now");
    const read = newPasswordFields(el);
    el.createDiv({ cls: C("muted"), text: "Older backups of the Ledger still open with the old password." });
    this.foot({
      text: "Change it",
      act: async () => {
        const next = read();
        if (!next) return false;
        if (!(await this.plugin.store.newSecret(s.input().value, s.way(), { way: "password", secret: next }))) return wrong(s.input(), s.way());
        new Notice("Password changed. Your other devices use it once this has synced.");
        return true;
      },
    });
  }
}

export class NewCodeModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin) {
    super(app, "New recovery code", "lock-window");
  }
  onOpen(): void {
    const el = this.contentEl;
    const code = newCode();
    const saved = codeFields(el, code);
    const now = secretField(el, "Password");
    this.foot({
      text: "Use this code",
      act: async () => {
        if (!saved()) return false;
        if (!(await this.plugin.store.newSecret(now.value, "password", { way: "recovery", secret: code }))) return wrong(now, "password");
        new Notice("The new recovery code works. The old one doesn't any more.");
        return true;
      },
    });
  }
}

export class TurnOffModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin, private after: () => void) {
    super(app, "Turn encryption off", "lock-window");
  }
  onOpen(): void {
    const el = this.contentEl;
    el.createDiv({ text: "Every note goes back to plain text, on all your devices. Anyone who can open this vault will be able to read your figures." });
    const now = secretField(el, "Password");
    this.foot({
      text: "Turn off",
      act: async () => {
        if (!(await this.plugin.store.turnOff(now.value))) return wrong(now, "password");
        this.after();
        new Notice("The Ledger's notes are plain text again.");
        return true;
      },
    });
    window.setTimeout(() => now.focus(), 50);
  }
}

/** Quick add without the password. It offers nothing from the Ledger, and can't show what it has saved. */
export class LockedAddModal extends LedgerModal {
  private mode: "out" | "in" | "move" = "out";
  private files: ReceiptBox;
  private said: () => { date: string; what: string; amount: number } = () => ({ date: todayISO(), what: "", amount: 0 });
  constructor(app: App, private plugin: BrewinLedgerPlugin, private pre: Prefill = {}) {
    super(app, "Add to the ledger", "entry-window");
    if (pre.move) this.mode = "move";
    this.files = new ReceiptBox(plugin, this.contentEl, () => this.said());
  }
  onClose(): void {
    super.onClose();
    this.files.close();
  }
  onOpen(): void {
    this.draw();
  }
  private draw(day = todayISO(), keep?: { amount: string; what: string; note: string }): void {
    const el = this.contentEl;
    el.empty();
    const today = todayISO();
    const { store, settings } = this.plugin;
    const move = this.mode === "move";
    segments<"out" | "in" | "move">(el, "Kind of entry", [["out", "Spent"], ["in", "Received"], ["move", "Moved"]], this.mode, (m) => {
      this.mode = m;
      this.draw(date.value, { amount: amount.value, what: what.value, note: note.value });
    });
    const big = el.createDiv({ cls: C("amount") });
    big.createSpan({ text: settings.currency });
    const amount = big.createEl("input", { attr: { type: "text", inputmode: "decimal", placeholder: "0.00", "aria-label": "Amount", autocomplete: "off" } });
    amount.value = keep?.amount ?? (this.pre.amount ? plainMoney(this.pre.amount) : "");
    const what = textField(el, move ? "What for (optional)" : "What", keep?.what ?? this.pre.what ?? "", { placeholder: move ? "Savings, cash out…" : "Shop, person, thing…" });
    const grid = el.createDiv({ cls: C("form") });
    const from = move ? textField(grid, "From account", "", { placeholder: "Part of its name" }) : null;
    const to = move ? textField(grid, "To account", "", { placeholder: "Part of its name" }) : null;
    const date = textField(grid, "Date", day, { type: "date" });
    const when = grid.createDiv({ cls: [C("chips"), C("when")] });
    for (const [t, v] of [["Today", today], ["Yesterday", addDays(today, -1)]]) chip(when, t, date.value === v, () => {
      date.value = v;
      for (const c of Array.from(when.children)) c.toggleClass("is-on", c.textContent === t);
    });
    const joint = this.mode !== "out" ? null : checkField(el, "For joint", false, "Bought with your money; the joint account pays you back.");
    this.said = () => ({ date: isISO(date.value) ? date.value : today, what: what.value.trim(), amount: toPence(amount.value) ?? 0 });
    this.files.draw(el);
    const note = textField(el, "Note (optional)", keep?.note ?? "");
    el.createDiv({ cls: C("muted"), text: move ? "The Ledger is locked, so it can't list your accounts. If what you type doesn't fit just one, it asks when you unlock." : "The Ledger is locked. This is encrypted now, and gets its account and category when you unlock." });
    const save = async (): Promise<boolean> => {
      const a = readMoney(amount);
      if (a === null) return false;
      if (a <= 0) return void new Notice("Type an amount above zero. Spent or Received says which way it went."), amount.focus(), false;
      if (!move && !what.value.trim()) return void new Notice("Say what it was."), what.focus(), false;
      if (!isISO(date.value)) return void new Notice("Pick a date."), false;
      const e = { date: date.value, amount: this.mode === "out" ? -a : a, what: what.value.trim(), joint: !!joint?.checked, note: note.value.trim(), id: newId(), ...(move ? { move: { from: from!.value.trim(), to: to!.value.trim() } } : {}) };
      await this.files.ready();
      await store.addLocked(e, this.files.fresh);
      this.pre = {};
      new Notice(`${e.what || "Moved"}: ${money(a, settings.currency)}. Saved for when you unlock.`);
      // Unlocked meanwhile, perhaps in another window: it can go straight in.
      await store.takeSealed();
      return true;
    };
    const foot = this.foot({ text: "Save", act: save });
    foot.prepend(button(foot, "Save and add another", {
      on: () => void this.run(async () => {
        if (await save()) {
          this.files.clear();
          this.draw(date.value);
        }
        return false;
      }),
    }));
    foot.prepend(button(foot, "Unlock instead", { on: () => {
      const pre: Prefill = { move, what: what.value.trim() || undefined, amount: toPence(amount.value) ?? undefined, files: this.files.fresh };
      this.close();
      new UnlockModal(this.app, this.plugin, () => this.plugin.quickAdd(pre)).open();
    } }));
    window.setTimeout(() => amount.focus(), 50);
  }
}

/** One line that can't be read, or a whole note's text: encrypted notes can't be opened to put it right. */
export class FixModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin, private p: Problem) {
    super(app, "Put this right", "fix-window");
  }
  onOpen(): void {
    const { store } = this.plugin;
    const { p } = this;
    const el = this.contentEl;
    el.createDiv({ cls: C("muted"), text: `${p.path.split("/").pop()!.replace(/\.md$/, "")}: ${p.why}` });
    const at = p.raw ? { line: p.line, raw: p.raw } : null;
    if (isDamaged(p.raw)) {
      el.createDiv({ text: "This line can't be recovered from here. A backup from before it was damaged will still have it. If you know what it was, add it again, then delete this one." });
      this.foot({ text: "Delete the line", act: () => store.fix(p.path, at, null) });
      return;
    }
    const box = field(el, at ? "The line" : "The note").createEl("textarea", { cls: C("raw"), attr: { rows: at ? "4" : "14", spellcheck: "false" } });
    box.value = at ? p.raw : store.textOf(p.path);
    this.foot({ text: "Save", act: () => store.fix(p.path, at, at ? box.value.replace(/\s*\n\s*/g, " ") : box.value) }, at ? { text: "Delete", act: () => store.fix(p.path, at, null) } : undefined);
  }
}
