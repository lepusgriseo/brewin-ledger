// Two tests that change nothing: does the recovery code open the Ledger, and does the latest backup open
// with the key that's open now. The backup is read on this computer only, in memory.

import { App, Platform } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { BackupReport, gunzip, newestOf, untar } from "./backupCheck";
import { niceDate } from "./dates";
import { C, LedgerModal, button, textField } from "./ui";

const LOCAL = "brewin-ledger-backups";
export const DEFAULT_BACKUPS = "~/.local/share/brewin-ledger-backups";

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

/** The newest backup in the folder, or its daily/ and monthly/ folders. Read with Node on the desktop; nothing is written. */
function newestBackup(folder: string): { path: string; date: string } | null {
  if (!Platform.isDesktopApp) throw new Error("Backups can only be read on a computer.");
  const fs = require("fs") as typeof import("fs");
  const path = require("path") as typeof import("path");
  const os = require("os") as typeof import("os");
  const root = folder.replace(/^~(?=\/|$)/, os.homedir());
  const all = [root, path.join(root, "daily"), path.join(root, "monthly")].filter((d) => fs.existsSync(d)).flatMap((d) => fs.readdirSync(d).map((n) => path.join(d, n)));
  return newestOf(all);
}
function readBackup(file: string): Uint8Array<ArrayBuffer> {
  if (!Platform.isDesktopApp) throw new Error("Backups can only be read on a computer.");
  const fs = require("fs") as typeof import("fs");
  const b = fs.readFileSync(file);
  return new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

export class TestBackupModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin) {
    super(app, "Test the latest backup");
  }
  onOpen(): void {
    const el = this.contentEl;
    if (!Platform.isDesktopApp) {
      el.createDiv({ text: "Backups are on the computer that makes them. Test them there." });
      return;
    }
    el.createDiv({ cls: C("muted"), text: "Opens the newest backup in memory with the key that's open now, and counts what's in it. Nothing is written or changed." });
    const folder = textField(el, "Backups folder, on this computer", String(this.app.loadLocalStorage(LOCAL) ?? DEFAULT_BACKUPS));
    const out = el.createDiv({ cls: C("callout") });
    out.setAttr("role", "status");
    out.addClass("is-hidden");
    const foot = el.createDiv({ cls: C("foot") });
    foot.createDiv({ cls: C("grow") });
    button(foot, "Close", { on: () => this.close() });
    const go = button(foot, "Test", { cta: true, on: () => void (async () => {
      go.disabled = true;
      out.removeClass("is-hidden");
      out.setText("Reading…");
      try {
        const where = folder.value.trim() || DEFAULT_BACKUPS;
        this.app.saveLocalStorage(LOCAL, where === DEFAULT_BACKUPS ? null : where);
        const b = newestBackup(where);
        if (!b) throw new Error("There's no backup there (ledger-YYYY-MM-DD.tar.gz).");
        const files = untar(await gunzip(readBackup(b.path)));
        this.show(out, b.date, await this.plugin.store.testBackup(files));
      } catch (e) {
        out.setText(`✗ ${(e as Error).message}`);
        out.addClass("is-over");
      } finally {
        go.disabled = false;
      }
    })() });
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
