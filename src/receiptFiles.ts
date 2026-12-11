// The Ledger's receipts as files in its Receipts folder. Plain, each is named after its entry and renamed
// with it. Encrypted, each is kept under a code that never changes, and its entry's name is shown instead.
// Remembers this session's renames and deletions, so undoing a change to an entry brings its files back too.

import { App, TFile, TFolder, normalizePath } from "obsidian";
import { Codec, isSealedFile, openFile, sealFile } from "./crypto";
import { Attach, asPlain, codeFor, extOf, fromPlain, isCoded, isMatching, isReceiptFile, matchingName } from "./receipts";
import type { Entry } from "./table";

export const RECEIPTS = "Receipts";
type Named = Pick<Entry, "date" | "what" | "amount">;
/** How many deleted files are held on to, for undo. */
const KEEP = 30;

export class ReceiptFiles {
  private renamed: [string, string][] = [];
  private binned = new Map<string, ArrayBuffer>();
  private made = new Set<string>();

  constructor(private app: App, private folder: () => string) {}

  private get dir(): string {
    return normalizePath(`${this.folder()}/${RECEIPTS}`);
  }
  holds = (path: string): boolean => path.startsWith(`${this.dir}/`);
  private at(name: string): TFile | null {
    const f = this.app.vault.getAbstractFileByPath(normalizePath(`${this.dir}/${name}`));
    return f instanceof TFile ? f : null;
  }
  /** A receipt's file. One whose encryption was being turned off may still be between two names. */
  find = (name: string): TFile | null => this.at(name) ?? (isCoded(name) ? this.at(asPlain(name)) : null);
  files(): TFile[] {
    const d = this.app.vault.getAbstractFileByPath(this.dir);
    return d instanceof TFolder ? d.children.filter((f): f is TFile => f instanceof TFile && isReceiptFile(f.name)) : [];
  }
  /** Whatever the capitals: some devices see "Shop.jpg" and "shop.jpg" as one file. */
  private taken = (name: string): boolean => this.files().some((f) => f.name.toLowerCase() === name.toLowerCase());
  forget(): void {
    this.renamed = [];
    this.binned.clear();
    this.made.clear();
  }

  // ── Saving ────────────────────────────────────────────────────────────────

  private async create(name: string, data: ArrayBuffer): Promise<void> {
    if (!this.app.vault.getAbstractFileByPath(this.dir)) await this.app.vault.createFolder(this.dir);
    await this.app.vault.createBinary(`${this.dir}/${name}`, data);
  }
  private async rename(from: string, to: string): Promise<void> {
    const f = this.find(from);
    if (!f) return;
    // Not through the file manager, which would change the row's link itself while we're changing it.
    await this.app.vault.rename(f, `${this.dir}/${to}`);
    this.renamed.push([from, to]);
    if (this.made.has(from)) this.made.add(to);
  }
  /** Saves new files, encrypted to `pub` when there is one. Gives back their names. */
  async add(e: Named, files: Attach[], pub: string | null): Promise<string[]> {
    const names: string[] = [];
    try {
      for (const a of files) {
        const name = pub ? codeFor(a.ext) : matchingName(e, a.ext, this.taken);
        await this.create(name, pub ? await sealFile(pub, a.data, name) : a.data);
        this.made.add(name);
        names.push(name);
      }
    } catch (err) {
      for (const n of names) await this.bin(n);
      throw err;
    }
    return names;
  }
  /** Gives an entry's files the names that match it. Encrypted ones keep their codes, as do ones not here yet. */
  async match(e: Named, names: string[]): Promise<string[]> {
    const out: string[] = [];
    for (const n of names) {
      const to = this.find(n) && !isMatching(e, n) ? matchingName(e, extOf(n), this.taken) : n;
      if (to !== n) await this.rename(n, to);
      out.push(to);
    }
    return out;
  }
  /** Puts files back under the names they had, after a change that didn't go through. */
  async unmatch(were: string[], now: string[]): Promise<void> {
    for (let i = 0; i < were.length; i++) if (were[i] !== now[i]) await this.rename(now[i], were[i]);
  }
  async bin(name: string): Promise<void> {
    const f = this.find(name);
    if (!f) return;
    this.binned.set(name, await this.app.vault.readBinary(f));
    for (const old of this.binned.keys()) if (this.binned.size > KEEP) this.binned.delete(old);
    await this.app.fileManager.trashFile(f);
  }
  /** After an undo: files the entries name again come back, and ones only the undone change had made go. */
  async afterUndo(linked: Set<string>): Promise<void> {
    for (const name of linked) {
      if (this.find(name)) continue;
      const seen = new Set<string>([name]);
      let now: string | undefined = name;
      while (now && !this.find(now)) {
        const last = this.renamed.filter(([from]) => from === now).pop()?.[1];
        now = last && !seen.has(last) ? last : undefined;
        if (now) seen.add(now);
      }
      const bytes = this.binned.get(name);
      if (now && !linked.has(now)) await this.rename(now, name);
      else if (bytes) {
        await this.create(name, bytes);
        this.binned.delete(name);
      }
    }
    for (const name of [...this.made]) if (!linked.has(name) && this.at(name)) await this.bin(name);
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  /** What a receipt holds. Null: it isn't here yet, or can't be opened. */
  async read(name: string, codec: Codec | null): Promise<ArrayBuffer | null> {
    const f = this.find(name);
    if (!f) return null;
    const raw = await this.app.vault.readBinary(f);
    if (!isSealedFile(raw)) return raw;
    return codec && ((await openFile(codec, raw))?.data ?? null);
  }

  // ── Turning encryption on and off ─────────────────────────────────────────

  /** Files that aren't under a code: plain, or stopped part way through being encrypted. */
  uncoded = (): TFile[] => this.files().filter((f) => !isCoded(f.name));
  /**
   * Encrypts a file where it is, has its entry name it by its code, then gives it that name. Stopping
   * anywhere loses nothing: the encrypted file says what it's to be called, so this carries on from there.
   */
  async encrypt(f: TFile, codec: Codec, relink: (from: string, to: string) => Promise<void>): Promise<void> {
    const raw = await this.app.vault.readBinary(f);
    let as = fromPlain(f.name) ?? codeFor(extOf(f.name));
    if (isSealedFile(raw)) {
      const o = await openFile(codec, raw);
      if (!o) throw new Error("It can't be opened with your key.");
      as = o.as;
    } else {
      const sealed = await sealFile(codec.public, raw, as);
      const back = await openFile(codec, sealed);
      if (!back || !sameBytes(back.data, raw)) throw new Error("It didn't read back the same, so it was left as it is.");
      await this.app.vault.modifyBinary(f, sealed);
    }
    await relink(f.name, as);
    if (!this.at(as)) await this.app.vault.rename(f, `${this.dir}/${as}`);
    // Already there, from Sync: this is a second copy, and encrypted by now.
    else if (f.name !== as) await this.app.fileManager.trashFile(f);
  }
  /** Writes one back as it was. Its name changes first, to one that says it may be plain. */
  async decrypt(f: TFile, codec: Codec): Promise<boolean> {
    const raw = await this.app.vault.readBinary(f);
    const o = isSealedFile(raw) ? await openFile(codec, raw) : { data: raw };
    if (!o) return false;
    if (isCoded(f.name)) await this.app.vault.rename(f, `${this.dir}/${asPlain(f.name)}`);
    await this.app.vault.modifyBinary(f, o.data);
    return true;
  }
}

function sameBytes(a: ArrayBuffer, b: ArrayBuffer): boolean {
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}
