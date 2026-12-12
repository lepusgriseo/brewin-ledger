// Two tests that change nothing: does the recovery code open the Ledger, and does a backup open with the
// key that's open now. The backup is a file you pick, read in memory: nothing outside the vault is opened
// any other way.

import { App } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { BackupReport, gunzip, newestOf, untar } from "./backupCheck";
import { niceDate } from "./dates";
import { C, LedgerModal, button, textField } from "./ui";


export class TestCodeModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin) {
    super(app, "Test the recovery code");
  }
  onOpen(): void {
    const el = this.contentEl;
    el.createDiv({ cls: C("muted"), text: "Type the code from where you saved it. This only checks that it opens the Ledger: nothing is changed, and the Ledger stays as it is." });
    const code = textField(el, "Recovery code", "", { placeholder: "0000-0000-…" });
    code.setAttr("autocapitalize", "characters");
    const out = el.createDiv({ cls: C("callout") });
    out.setAttr("role", "status");
    out.addClass("is-hidden");
    const foot = el.createDiv({ cls: C("foot") });
    foot.createDiv({ cls: C("grow") });
    button(foot, "Close", { on: () => this.close() });
    const go = button(foot, "Test", { cta: true, on: () => void (async () => {
      if (!code.value.trim()) return code.focus();
      go.disabled = true;
      out.removeClass("is-hidden");
      out.setText("Testing…");
      try {
        const ok = await this.plugin.store.testSecret(code.value, "recovery");
        out.setText(ok ? "✓ This code opens your Ledger. Keep it where it is." : "✗ That code doesn't open it. Check it was typed as saved. If it's lost, make a new one in settings while you still know the password.");
        out.toggleClass("is-over", !ok);
      } catch (e) {
        out.setText(`✗ ${(e as Error).message}`);
      } finally {
        go.disabled = false;
        code.value = "";
      }
    })() });
    window.setTimeout(() => code.focus(), 50);
  }
}

export class TestBackupModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin) {
    super(app, "Test a backup");
  }
  onOpen(): void {
    const el = this.contentEl;
    el.createDiv({ cls: C("muted"), text: "Pick a backup (ledger-YYYY-MM-DD.tar.gz). It's opened in memory with the key that's open now, and what's in it is counted. Nothing is written or changed." });
    const out = el.createDiv({ cls: C("callout") });
    out.setAttr("role", "status");
    out.addClass("is-hidden");
    // The system's own file picker: the plugin sees only the file you choose.
    const pick = el.createEl("input", { cls: "is-hidden", attr: { type: "file", accept: ".gz,.tgz,application/gzip" } });
    const foot = el.createDiv({ cls: C("foot") });
    foot.createDiv({ cls: C("grow") });
    button(foot, "Close", { on: () => this.close() });
    const go = button(foot, "Choose a backup", { cta: true, on: () => pick.click() });
    pick.addEventListener("change", () => void (async () => {
      const file = pick.files?.[0];
      pick.value = "";
      if (!file) return;
      go.disabled = true;
      out.removeClass("is-hidden", "is-over");
      out.setText("Reading…");
      try {
        // The day it was made: from its name, or else when the file was last changed.
        const date = newestOf([file.name])?.date ?? new Date(file.lastModified).toISOString().slice(0, 10);
        // The browser's own words for a file that isn't gzip ("Failed to fetch") help no one.
        const files = await gunzip(new Uint8Array(await file.arrayBuffer())).then(untar, () => {
          throw new Error(`${file.name} isn't a .tar.gz file, so it isn't a Ledger backup.`);
        });
        this.show(out, date, await this.plugin.store.testBackup(files));
      } catch (e) {
        out.setText(`✗ ${e instanceof Error ? e.message : String(e)}`);
        out.addClass("is-over");
      } finally {
        go.disabled = false;
      }
    })());
  }
  private show(out: HTMLElement, date: string, r: BackupReport): void {
    const lines: string[] = [];
    const good = r.notes > 0 && r.shut === 0 && (r.sameKey !== false);
    lines.push(`${good ? "✓" : "✗"} The backup from ${niceDate(date)}: ${r.notes} note${r.notes === 1 ? "" : "s"}, ${r.entries} entr${r.entries === 1 ? "y" : "ies"}${r.newest ? `, the newest from ${niceDate(r.newest)}` : ""}.`);
    if (r.opened) lines.push(`${r.opened} encrypted note${r.opened === 1 ? "" : "s"} opened with your key.`);
    if (r.shut) lines.push(`${r.shut} can't be opened with the key that's open now.`);
    if (r.sameKey === false) lines.push("Its key isn't the one open now: it opens with the password and code you had then.");
    if (r.plain) lines.push(`${r.plain} note${r.plain === 1 ? " is" : "s are"} plain text in it${this.plugin.store.mode === "open" ? ", from before encryption was on. Later backups are encrypted" : ""}.`);
    if (!r.notes) lines.push("It has no Ledger notes in it.");
    out.empty();
    for (const l of lines) out.createDiv({ text: l });
    out.toggleClass("is-over", !good);
  }
}
