// Between the store and the vault. The store names its notes by where they'd be in plain text
// ("Accounts/Everyday.md") and works on plain text; once the Ledger is encrypted, this keeps each one
// under a meaningless name, encrypted line by line. With no open key it reads and writes them as they are.

import { App, TFile, TFolder, normalizePath } from "obsidian";
import { Codec, KeyNote, isEncrypted, readKeyNote, seal } from "./crypto";
import { joinNotes, sortMonth } from "./table";
import { notesIn } from "./notesIn";

const KEY = "Key.md";
const SEALED = "Added while locked.md";
const NOTES = "Notes";
const SEALED_HEAD = "Entries added while the Ledger was locked. They join it the next time it's unlocked.\n\n";
/** Where the Ledger's own notes are when they're plain. Anything else in the folder is left alone. */
const OURS = /^(Budget\.md|Planned\.md|(Transactions|Accounts|Bills|Goals|Payslips|Metals\/Lots|Metals\/Sales)\/.+\.md|Metals\/Presets\.md)$/;

/** An encrypted note, opened. */
interface Opened {
  rel: string;
  text: string;
  /** Other copies Sync put in the same file that couldn't be joined to the first. */
  spare: string[];
}

export class VaultFiles {
  /** The open key. Null while the notes are plain, or locked. */
  codec: Codec | null = null;
  /** Where each encrypted note is kept, by its own path. */
  private at = new Map<string, string>();

  constructor(private app: App, private folder: () => string) {}

  // ── Where things are ──────────────────────────────────────────────────────

  get keyPath(): string {
    return `${this.folder()}/${KEY}`;
  }
  get sealedPath(): string {
    return `${this.folder()}/${SEALED}`;
  }
  rel = (path: string): string => path.slice(this.folder().length + 1);
  full = (rel: string): string => `${this.folder()}/${rel}`;
  isOurs = (path: string): boolean => path.startsWith(this.folder() + "/") && OURS.test(this.rel(path));
  all = (): TFile[] => notesIn(this.app, this.folder());

  private real(path: string): TFile | null {
    const f = this.app.vault.getAbstractFileByPath(path);
    return f instanceof TFile ? f : null;
  }
  private async home(path: string): Promise<string> {
    return `${this.folder()}/${NOTES}/${await this.codec!.nameFor(this.rel(path))}.md`;
  }
  private async find(path: string): Promise<TFile | null> {
    if (!this.codec) return this.real(path);
    const known = this.at.get(path);
    return (known ? this.real(known) : null) ?? this.real(await this.home(path));
  }
  async exists(path: string): Promise<boolean> {
    return !!(await this.find(path));
  }
  /** The path a note goes by, from the file it's kept in. */
  nameOf(file: string): string | null {
    if (!this.codec) return file;
    for (const [path, at] of this.at) if (at === file) return path;
    return null;
  }
  forget(path?: string): void {
    if (path) this.at.delete(path);
    else this.at.clear();
  }
  private async ensureFolder(path: string): Promise<void> {
    let at = "";
    for (const part of path.split("/")) {
      at = at ? `${at}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(at)) await this.app.vault.createFolder(at);
    }
  }
  /** Saves only if the file still says what was read. False: it has changed since. */
  private async swap(f: TFile, was: string, next: string): Promise<boolean> {
    let same = false;
    await this.app.vault.process(f, (t) => {
      same = t === was;
      return same ? next : t;
    });
    return same;
  }
  private async create(path: string, text: string): Promise<void> {
    await this.ensureFolder(path.slice(0, path.lastIndexOf("/")));
    await this.app.vault.create(path, text);
  }

  // ── The key ───────────────────────────────────────────────────────────────

  async keyText(): Promise<string | null> {
    const f = this.real(this.keyPath);
    return f ? this.app.vault.read(f) : null;
  }
  async key(): Promise<KeyNote | null> {
    const t = await this.keyText();
    return t === null ? null : readKeyNote(t);
  }
  async writeKey(text: string, was: string | null): Promise<void> {
    const f = this.real(this.keyPath);
    if (!f && was === null) return this.create(this.keyPath, text);
    if (!f || was === null || !(await this.swap(f, was, text))) throw new Error("The Ledger's key note has changed since. Nothing was saved: try again.");
  }

  // ── Encrypted notes ───────────────────────────────────────────────────────

  async open(raw: string): Promise<Opened | null> {
    const d = await this.codec!.decode(raw);
    if (d.path === null || !d.parts.length) return null;
    const spare: string[] = [];
    const text = d.parts.slice(1).reduce((a, b) => {
      const both = joinNotes(d.path!, a, b);
      if (both === null) spare.push(b);
      return both ?? a;
    }, d.parts[0]);
    return { rel: d.path, text, spare };
  }
  /** Reads an encrypted file and remembers where it is. Null: this key doesn't open it. */
  async take(f: TFile, raw: string): Promise<(Opened & { path: string; copy: boolean; instead: TFile | null }) | null> {
    const o = await this.open(raw);
    if (!o) return null;
    const path = this.full(o.rel);
    const known = this.at.get(path);
    // Two files for one note: the one under the right name is the note, and the other is the copy.
    const other = known && known !== f.path ? this.real(known) : null;
    const copy = !!other && f.path !== (await this.home(path));
    if (!copy) this.at.set(path, f.path);
    return { ...o, path, copy, instead: copy ? null : other };
  }

  // ── Reading and writing, plain or not ─────────────────────────────────────

  async read(path: string): Promise<string | null> {
    const f = await this.find(path);
    if (!f) return null;
    const raw = await this.app.vault.read(f);
    if (!this.codec) return raw;
    return (await this.open(raw))?.text ?? null;
  }

  /** Changes a note, or makes it: `change` gets null when there isn't one. */
  async write(path: string, change: (text: string | null) => string): Promise<{ before: string | null; after: string }> {
    if (!this.codec) {
      const f = this.real(path);
      if (!f) {
        const after = change(null);
        await this.create(path, after);
        return { before: null, after };
      }
      let before = "";
      const after = await this.app.vault.process(f, (t) => change((before = t)));
      return { before, after };
    }
    // Encrypting can't be done inside `process`, so: read, work it out, then save only if it's still what was read.
    const codec = this.codec;
    const rel = this.rel(path);
    for (let tries = 0; tries < 8; tries++) {
      const f = await this.find(path);
      if (!f) {
        const after = change(null);
        const at = await this.home(path);
        const raw = await codec.encode(rel, after);
        if (this.real(at)) continue;
        await this.create(at, raw);
        this.at.set(path, at);
        return { before: null, after };
      }
      const was = await this.app.vault.read(f);
      const o = await this.open(was);
      if (!o || o.rel !== rel) throw new Error("This note can't be opened, so it wasn't changed.");
      if (o.spare.length) throw new Error("This note has two versions. Lock and unlock the Ledger to separate them, then try again.");
      const after = change(o.text);
      const raw = await codec.encode(rel, after);
      if (await this.swap(f, was, raw)) return { before: o.text, after };
    }
    throw new Error("The note kept changing while it was being saved. Try again.");
  }

  /** Renames a note. Plain: Obsidian changes the links to it. Encrypted: its new name is written inside it. */
  async move(from: string, to: string): Promise<void> {
    const f = await this.find(from);
    if (!f) throw new Error(`There's no note at ${from}.`);
    if (!this.codec) return this.app.fileManager.renameFile(f, to);
    const text = await this.read(from);
    if (text === null) throw new Error("This note can't be opened, so it wasn't changed.");
    const raw = await this.codec.encode(this.rel(to), text);
    const home = await this.home(to);
    await this.app.vault.modify(f, raw);
    this.at.delete(from);
    this.at.set(to, f.path);
    if (home !== f.path && !this.real(home)) {
      await this.app.vault.rename(f, home);
      this.at.set(to, home);
    }
  }
  async bin(path: string): Promise<void> {
    const f = await this.find(path);
    if (f) await this.app.fileManager.trashFile(f);
    this.at.delete(path);
  }

  // ── Turning it on and off ─────────────────────────────────────────────────

  /**
   * Encrypts a plain note where it is, checks it opens again, then gives it its new name. Never deletes:
   * a plain copy would be left in the bin. False when there's already a note for that path.
   */
  async encrypt(f: TFile): Promise<boolean> {
    const codec = this.codec!;
    const path = f.path;
    const rel = this.rel(path);
    if (await this.find(path)) return false;
    const home = await this.home(path);
    for (let tries = 0; tries < 8; tries++) {
      const text = await this.app.vault.read(f);
      if (isEncrypted(text)) break;
      const raw = await codec.encode(rel, text);
      const back = await codec.decode(raw);
      if (back.path !== rel || back.parts.length !== 1 || back.parts[0] !== text) throw new Error(`${f.basename} didn't read back the same, so it was left as it is.`);
      if (await this.swap(f, text, raw)) break;
      if (tries === 7) throw new Error(`${f.basename} kept changing while it was being encrypted. Try again.`);
    }
    await this.settle(f, home);
    this.at.set(path, f.path);
    return true;
  }
  /** Puts an encrypted note under its right name, if that's free. */
  async settle(f: TFile, home: string): Promise<void> {
    if (f.path === home || this.real(home)) return;
    await this.ensureFolder(home.slice(0, home.lastIndexOf("/")));
    // Not through the file manager, which would change links in other notes to the new name.
    await this.app.vault.rename(f, home);
  }
  homeOf = (path: string): Promise<string> => this.home(path);

  /** Bins a file whose contents are kept elsewhere, written over first so no plain text reaches the bin. */
  async discard(f: TFile): Promise<void> {
    if (!isEncrypted(await this.app.vault.read(f))) await this.app.vault.modify(f, "");
    await this.app.fileManager.trashFile(f);
  }

  /** Writes a note back as plain text, under its own name. */
  async decrypt(path: string): Promise<void> {
    const f = await this.find(path);
    let text = await this.read(path);
    if (!f || text === null) throw new Error(`${path.split("/").pop()} can't be opened.`);
    if (this.rel(path).startsWith("Transactions/")) text = sortMonth(text);
    if (f.path !== path && this.real(path)) throw new Error(`There's already a plain note at ${path}.`);
    // Renamed first: until it's plain, the note itself says what it's called, so stopping here loses nothing.
    if (f.path !== path) {
      await this.ensureFolder(path.slice(0, path.lastIndexOf("/")));
      await this.app.vault.rename(f, path);
    }
    await this.app.vault.modify(f, text);
    this.at.delete(path);
  }
  /** Removes the key and the waiting list, once there's nothing left that needs them. */
  async dropKey(): Promise<void> {
    for (const path of [this.sealedPath, this.keyPath]) {
      const f = this.real(path);
      if (f) await this.app.fileManager.trashFile(f);
    }
  }
  /** Removes the Ledger's folders that have been left with nothing in them. */
  async tidyFolders(names: string[]): Promise<void> {
    for (const n of names) {
      const d = this.app.vault.getAbstractFileByPath(normalizePath(this.full(n)));
      if (d instanceof TFolder && !d.children.length) await this.app.fileManager.trashFile(d);
    }
  }

  // ── Entries added while locked ────────────────────────────────────────────

  async addSealed(json: string): Promise<void> {
    const key = await this.key();
    if (!key) throw new Error("The Ledger's key note is missing, so this can't be saved safely.");
    const line = await seal(key.public, json);
    const f = this.real(this.sealedPath);
    if (f) await this.app.vault.process(f, (t) => `${t.trim() ? t.replace(/\s*$/, "\n") : SEALED_HEAD}${line}\n`);
    else await this.create(this.sealedPath, `${SEALED_HEAD}${line}\n`);
  }
  /** The waiting entries: each line, and what it holds (null when it can't be opened). */
  async sealed(): Promise<{ line: string; json: string | null }[]> {
    const f = this.real(this.sealedPath);
    if (!f || !this.codec) return [];
    const codec = this.codec;
    const lines = (await this.app.vault.read(f)).split("\n").map((l) => l.trim()).filter((l) => l && !l.includes(" "));
    return Promise.all(lines.map(async (line) => ({ line, json: await codec.unseal(line) })));
  }
  async dropSealed(line: string): Promise<void> {
    const f = this.real(this.sealedPath);
    if (f) await this.app.vault.process(f, (t) => t.split("\n").filter((l) => l.trim() !== line).join("\n"));
  }
}

export const SUBFOLDERS = ["Transactions", "Accounts", "Bills", "Goals"];
export const NOTES_FOLDER = NOTES;
