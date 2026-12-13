// The ledger's notes, held as text and read from that text: what a write returns is what is shown
// next, so nothing waits for Obsidian's cache. Every change goes to a note and only the lines or
// properties it means to change are touched.

import { App, TAbstractFile, TFile, getFrontMatterInfo, normalizePath, parseYaml, stringifyYaml } from "obsidian";
import { Account, Accounts, ADJUSTMENT, NO_SPEND, TRANSFER, accountIndex, isNoSpend, isPosted, loggedOn, findAccount, joinPots, unknownAccounts, whole } from "./ledger";
import { Bill, due, posting } from "./bills";
import { Goal } from "./goals";
import { agreedFor } from "./reconcile";
import { plainMoney } from "./money";
import type { Payslip } from "./payslip";
import { Disposal, Lot, MetalProblems, checkDisposal, checkLot, disposalsOf, metalProblems } from "./metals";
import { disposalFm, disposalFrom, disposalName, invoiceNamed, lotFm, lotFrom, lotName } from "./metalRecords";
import { Spot, heldValue } from "./metalHoldings";
import { PRESETS_NOTE, Preset, readPresets, withPreset, withoutPreset } from "./metalPresets";
import { BANKS_NOTE, BankColour, readBankColours, withBankColour } from "./bankColours";
import { FM, accountFm, accountFrom, billFrom, filled, goalFrom, merge, payslipFrom } from "./records";
import { Category, Entry, Planned, Problem, Row, addEntry, entryLine, addPlanned, appendEntry, changeEntry, dedupe, joinNotes, newMonthText, plannedLine, readBudget, readMonth, readPlanned, recategorise, replaceLine, same, writeBudget } from "./table";
import { Payee, payees } from "./payees";
import { addDays, isMonth, monthOf, todayISO } from "./dates";
import { Codec, createKey, isDamaged, isEncrypted, openKey, readKeyNote, relock, Way } from "./crypto";
import { Sealed, place, placeMove, readSealed, sealedText, usualAccount } from "./sealed";
import { NOTES_FOLDER, SUBFOLDERS, VaultFiles } from "./vaultFile";
import { yaml } from "./yaml";
import { OtherBudget, budgetAt, keepPast, readOther, setMonth } from "./budgets";
import { BackupReport, TarFile, checkBackup } from "./backupCheck";
import { TagBudget, readTagBudgets, setTagBudget } from "./tags";
import { NeedKind, NeedRule, readNeeds, setNeeds } from "./needs";
import { addNotBill, readNotBills } from "./repeats";
import { Carried, CarryMode, CarryRule, carriedInto, readCarry, setCarry, withCarried } from "./carry";
import { UndoStack, stepLabel, undoAction } from "./undo";
import { ReceiptFiles } from "./receiptFiles";
import { Attach, extOf, isCoded, isMatching } from "./receipts";

export interface StoreSettings {
  folder: string;
  hub: string;
  postBills: boolean;
}

export interface Data {
  accounts: Account[];
  ix: Accounts;
  rows: Row[];
  bills: Bill[];
  goals: Goal[];
  payslips: Payslip[];
  /** Precious metals bought: one purchase of one product each, never changed by a sale. */
  lots: Lot[];
  /** Sales of metal, one for each lot a sale drew from. */
  disposals: Disposal[];
  /** Your own metal product presets (the built-in ones aren't notes). */
  presets: Preset[];
  /** Your colour for each bank, by its name in lower case. */
  bankColours: Map<string, BankColour>;
  cats: Category[];
  /** Budgets from before a change, and for one month only. */
  other: OtherBudget[];
  /** Budgets for tags, such as a trip. */
  tagBudgets: TagBudget[];
  /** Categories whose budget carries into the next month. */
  carry: CarryRule[];
  /** Which categories are needs, and which wants. */
  needs: NeedRule[];
  /** Spending that repeats but isn't a bill: not offered as one. */
  notBills: string[];
  planned: Planned[];
  payees: Payee[];
  /** Lines and notes that couldn't be read, or name an account with no note. */
  problems: Problem[];
  /** Entries posted twice by two devices: counted once, and safe to remove. */
  extra: Row[];
  /** Entries added while locked that have no account to go to yet. */
  waiting: number;
  /** Receipts in the folder that no entry names. */
  loose: string[];
  /** Moves added while locked whose accounts weren't clear from what was typed. */
  moves: Sealed[];
}

/**
 * plain: not encrypted. locked: encrypted, and waiting for the password. open: encrypted, and unlocked
 * on this device until it locks. nokey: encrypted, but the note with the key isn't here.
 */
export type Mode = "plain" | "locked" | "open" | "nokey";

const SUB = { months: "Transactions", accounts: "Accounts", bills: "Bills", goals: "Goals", payslips: "Payslips", lots: "Metals/Lots", sales: "Metals/Sales" } as const;
export type NoteKind = "accounts" | "bills" | "goals" | "payslips" | "lots" | "sales";

/** Characters a file name can't have on any platform Obsidian runs on, and the arrow transfers use. */
export const safeName = (s: string): string => s.replace(/[\\/:*?"<>|#^[\]→]/g, " ").replace(/->/g, " ").replace(/\s+/g, " ").trim();
export const newId = (): string => Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, "0");

export class LedgerStore {
  private texts = new Map<string, string>();
  private memo: Data | null = null;
  private listeners = new Set<() => void>();
  /** Spot prices for valuing metal, set by the plugin: none when prices are off. */
  spot: () => Spot = () => ({});
  private posting = false;
  ready = false;
  mode: Mode = "plain";
  undo = new UndoStack();
  private files: VaultFiles;
  private receipts: ReceiptFiles;
  /** Receipts of entries still waiting to come in. */
  private held: string[] = [];
  /** Entries being saved just now, whose receipts are there before they are. */
  private filing = 0;
  /** Files as last read, so our own writes aren't opened twice. */
  private raws = new Map<string, string>();
  /** Encrypted files this key doesn't open. */
  private shut = new Set<string>();
  /** Plain notes that couldn't be encrypted just now, and why. */
  private bare = new Map<string, string>();
  private loading = false;
  private waiting = 0;
  private moves: { line: string; s: Sealed }[] = [];
  /** Moves on with each lock and reload: work begun before it must not put figures back after it. */
  private turn = 0;
  private queue: Promise<unknown> = Promise.resolve();
  /** While notes are being encrypted or decrypted, their changes are our own. */
  private converting = false;

  /** Told when something is logged by hand: its date, and nothing else. */
  onLogged: ((date: string) => void) | null = null;

  constructor(private app: App, private settings: () => StoreSettings) {
    this.files = new VaultFiles(app, () => this.folder);
    this.receipts = new ReceiptFiles(app, () => this.folder);
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  get folder(): string {
    return normalizePath(this.settings().folder.trim() || "Ledger");
  }
  inFolder = (path: string): boolean => path.startsWith(this.folder + "/") && path.endsWith(".md");
  monthPath = (month: string): string => `${this.folder}/${SUB.months}/${month}.md`;
  get budgetPath(): string {
    return `${this.folder}/Budget.md`;
  }
  get plannedPath(): string {
    return `${this.folder}/Planned.md`;
  }
  /** Whether anything has been set up here yet. */
  get started(): boolean {
    return this.texts.size > 0 || this.mode !== "plain";
  }
  /** Whether there are figures to show: read, and not locked. */
  get isOpen(): boolean {
    return this.ready && (this.mode === "plain" || this.mode === "open");
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  notify(): void {
    this.memo = null;
    for (const fn of [...this.listeners]) fn();
  }

  async load(): Promise<void> {
    const turn = ++this.turn;
    const files = this.files.all();
    // By file rather than path: Sync may rename one while the others are still being read.
    const raws = new Map<TFile, string>();
    await Promise.all(files.map(async (f) => raws.set(f, await this.app.vault.cachedRead(f))));
    if (turn !== this.turn) return;
    const keyText = [...raws].find(([f]) => f.path === this.files.keyPath)?.[1];
    const key = keyText === undefined ? null : readKeyNote(keyText);
    const encrypted = keyText !== undefined || [...raws.values()].some(isEncrypted);
    // A different key (another folder, or one made afresh elsewhere) has to be opened with its own password.
    if (this.files.codec && this.files.codec.public !== key?.public) this.files.codec = null;
    const mode: Mode = !encrypted ? "plain" : !key ? "nokey" : this.files.codec ? "open" : "locked";
    this.clear();
    if (mode !== "open") this.mode = mode;
    if (mode === "plain") for (const [f, text] of raws) this.texts.set(f.path, text);
    else if (mode === "open") {
      this.loading = true;
      try {
        await this.openAll(files, raws, turn);
      } finally {
        if (turn === this.turn) this.loading = false;
      }
      if (turn !== this.turn) return;
      this.mode = "open";
    }
    this.ready = true;
    // The figures don't depend on it, so a receipt that can't be seen to mustn't hold them up.
    await this.settleReceipts().catch((e) => console.error("Brewin Ledger: couldn't see to a receipt", e));
    if (turn === this.turn) this.notify();
  }
  /** Drops everything that was read, keeping the key if it's open. */
  private clear(): void {
    this.texts = new Map();
    this.raws = new Map();
    this.shut = new Set();
    this.bare = new Map();
    this.loading = false;
    this.files.forget();
    this.waiting = 0;
    this.moves = [];
    this.held = [];
    this.memo = null;
  }

  /** Opens every encrypted note, and sees to anything left half done: by us, by Sync, or by another device. */
  private async openAll(files: TFile[], raws: Map<TFile, string>, turn: number): Promise<void> {
    const copies: { f: TFile; path: string; text: string }[] = [];
    const spare: { path: string; text: string }[] = [];
    const plain: TFile[] = [];
    const placed: TFile[] = [];
    for (const f of files) {
      const raw = raws.get(f)!;
      if (f.path === this.files.keyPath || f.path === this.files.sealedPath) continue;
      if (!isEncrypted(raw)) {
        if (this.files.isOurs(f.path)) plain.push(f);
        continue;
      }
      const o = await this.files.take(f, raw);
      if (turn !== this.turn) return;
      this.raws.set(f.path, raw);
      if (!o) {
        this.shut.add(f.path);
        continue;
      }
      if (o.copy) copies.push({ f, path: o.path, text: o.text });
      else {
        // It may have taken the place of a copy read before it.
        if (o.instead) copies.push({ f: o.instead, path: o.path, text: this.texts.get(o.path) ?? "" });
        this.texts.set(o.path, o.text);
        placed.push(f);
      }
      for (const text of o.spare) spare.push({ path: o.path, text });
    }
    const strays: TFile[] = [];
    for (const f of placed) if (!copies.some((c) => c.f === f) && f.path !== (await this.files.homeOf(this.files.nameOf(f.path) ?? f.path))) strays.push(f);
    if (turn !== this.turn || (!copies.length && !spare.length && !plain.length && !strays.length)) return;
    await this.alone(async () => {
      for (const s of spare) await this.absorb(s.path, s.text);
      for (const c of copies) {
        await this.absorb(c.path, c.text);
        await this.files.discard(c.f);
      }
      for (const f of strays) await this.settleName(f);
      for (const f of plain) {
        try {
          await this.adopt(f);
        } catch (e) {
          this.bare.set(f.path, (e as Error).message);
        }
      }
    });
  }
  private async settleName(f: TFile): Promise<void> {
    const path = this.files.nameOf(f.path);
    if (!path) return;
    const was = f.path;
    await this.files.settle(f, await this.files.homeOf(path));
    if (f.path !== was) await this.files.take(f, await this.app.vault.read(f));
  }
  /** Encrypts a plain note that has turned up: from before it was turned on, or from a device that hasn't caught up. */
  private async adopt(f: TFile): Promise<void> {
    const path = f.path;
    const text = await this.app.vault.read(f);
    if (await this.files.encrypt(f)) this.texts.set(path, (await this.files.read(path)) ?? text);
    else {
      await this.absorb(path, text);
      await this.files.discard(f);
    }
    this.memo = null;
  }
  /** Joins a second copy of a note to the one that's kept; what can't be joined is kept beside it. */
  private async absorb(path: string, text: string): Promise<void> {
    const rel = this.files.rel(path);
    const now = await this.files.read(path);
    if (now !== null && now.trim() === text.trim()) return;
    if (now !== null && joinNotes(rel, now, text) !== null) {
      const r = await this.files.write(path, (t) => joinNotes(rel, t ?? text, text) ?? t ?? text);
      this.texts.set(path, r.after);
      return;
    }
    let to = path;
    for (let n = 2; await this.files.exists(to); n++) {
      to = path.replace(/\.md$/, ` (${n}).md`);
      // The same second version, kept the last time.
      if ((await this.files.read(to))?.trim() === text.trim()) return;
    }
    this.texts.set(to, (await this.files.write(to, () => text)).after);
  }

  /** Runs one of these at a time, with our own changes to the notes not read back in. */
  private alone<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(async () => {
      this.converting = true;
      try {
        return await work();
      } finally {
        this.converting = false;
      }
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** A note in the folder changed: by hand, through Sync, or by us. */
  async fileChanged(f: TAbstractFile): Promise<void> {
    if (this.ready && !this.converting && this.receipts.holds(f.path)) {
      if (!this.isOpen) return;
      if (this.mode === "open" && f instanceof TFile && !isCoded(f.name)) await this.settleReceipts();
      return this.notify();
    }
    if (!this.ready || this.converting || !(f instanceof TFile) || !this.inFolder(f.path)) return;
    const turn = this.turn;
    const path = f.path;
    const text = await this.app.vault.read(f);
    if (turn !== this.turn || this.converting) return;
    if (path === this.files.keyPath) {
      // Turned on elsewhere, or the password changed there: the key inside is still the one that's open.
      if (this.mode !== "open" || readKeyNote(text)?.public !== this.files.codec?.public) await this.load();
      return;
    }
    if (this.mode === "plain") {
      if (isEncrypted(text)) return this.load();
      if (this.texts.get(path) === text) return;
      this.texts.set(path, text);
      return this.notify();
    }
    if (this.mode !== "open") return;
    if (path === this.files.sealedPath) return void (await this.takeSealed());
    if (!isEncrypted(text)) {
      if (this.files.isOurs(path)) await this.load();
      return;
    }
    if (this.raws.get(path) === text) return;
    this.raws.set(path, text);
    const o = await this.files.take(f, text);
    if (turn !== this.turn) return;
    if (!o) this.shut.add(path);
    else {
      this.shut.delete(path);
      if (o.copy || o.instead || o.spare.length) return this.load();
      if (this.texts.get(o.path) === o.text) return;
      this.texts.set(o.path, o.text);
    }
    this.notify();
  }
  fileGone(file: string): void {
    if (this.converting || !this.ready) return;
    if (this.receipts.holds(file)) return this.isOpen ? this.notify() : undefined;
    if (file === this.files.keyPath || this.mode === "nokey") return void this.load();
    this.raws.delete(file);
    const shut = this.shut.delete(file);
    const path = this.files.nameOf(file);
    if (path && this.mode === "open") this.files.forget(path);
    if ((path && this.texts.delete(path)) || shut) this.notify();
  }

  // ── The lock ──────────────────────────────────────────────────────────────

  /** Opens the Ledger on this device. False: that isn't the password (or recovery code). */
  async unlock(secret: string, way: Way): Promise<boolean> {
    const text = await this.files.keyText();
    if (text === null) throw new Error("The Ledger's key note isn't here. Wait for Sync, or put Key.md back from a backup.");
    const codec = await openKey(text, secret, way);
    if (!codec) return false;
    this.files.codec = codec;
    await this.load();
    await this.takeSealed();
    return true;
  }
  /** Forgets the key and every figure, and what could be undone. */
  lock(): void {
    if (this.mode !== "open" && !this.files.codec) return;
    if (this.converting) return void this.queue.then(() => this.lock());
    this.turn++;
    this.files.codec = null;
    this.clear();
    this.forgetChanges();
    this.mode = "locked";
    this.notify();
  }
  private forgetChanges(): void {
    this.undo = new UndoStack();
    this.receipts.forget();
  }
  /** Encrypts every note. The code is the only way back in without the password. */
  async turnOn(password: string, code: string): Promise<void> {
    if (this.mode !== "plain") throw new Error("The Ledger is already encrypted.");
    const { text, codec } = await createKey(password, code);
    await this.start(text, codec);
  }
  private async start(text: string, codec: Codec): Promise<void> {
    await this.alone(async () => {
      // The key first: if anything stops this part way, unlocking carries on from there.
      await this.files.writeKey(text, null);
      this.files.codec = codec;
      this.forgetChanges();
    });
    await this.load();
    const left = this.files.all().filter((f) => this.files.isOurs(f.path));
    const bare = this.receipts.uncoded().length;
    if (bare) throw new Error(`${bare} receipt${bare === 1 ? " wasn't" : "s weren't"} encrypted. Lock and unlock the Ledger to try again.`);
    if (left.length) throw new Error(`${left.length} note${left.length === 1 ? " wasn't" : "s weren't"} encrypted. Lock and unlock the Ledger to try again.`);
    await this.alone(() => this.files.tidyFolders(SUBFOLDERS));
  }
  /** Writes every note back as plain text and removes the key. False: that isn't the password. */
  async turnOff(secret: string): Promise<boolean> {
    const text = await this.files.keyText();
    const codec = text === null ? null : await openKey(text, secret, "password");
    if (!codec) return false;
    this.files.codec = codec;
    await this.load();
    await this.takeSealed();
    if (this.shut.size) throw new Error("Some notes can't be opened. See what needs a look first.");
    if (this.waiting || this.moves.length) throw new Error("Entries added while locked are still waiting. Finish those first.");
    await this.alone(async () => {
      for (const f of this.receipts.files()) {
        if (await this.receipts.decrypt(f, codec)) continue;
        const of = this.data().rows.find((r) => r.receipts?.includes(f.name));
        throw new Error(`The receipt ${of ? `for ${of.what}, ${of.date},` : "no entry has"} can't be opened. Remove it, then try again.`);
      }
      for (const path of [...this.texts.keys()]) await this.files.decrypt(path);
      // The key last: until it's gone, unlocking puts things back as they were.
      await this.files.dropKey();
      await this.files.tidyFolders([NOTES_FOLDER]);
      this.files.codec = null;
      this.forgetChanges();
    });
    await this.load();
    return true;
  }
  /** Whether a password or recovery code opens the Ledger. Nothing is kept or changed. */
  async testSecret(secret: string, way: Way): Promise<boolean> {
    const text = await this.files.keyText();
    if (text === null) throw new Error("The Ledger's key note isn't here.");
    return !!(await openKey(text, secret, way));
  }
  /** What a backup's files hold, opened with the key that's open now. */
  testBackup = (files: TarFile[]): Promise<BackupReport> => checkBackup(files, this.files.codec);
  /** Changes the password or the recovery code. False: the secret given doesn't open it. */
  async newSecret(secret: string, way: Way, next: { way: Way; secret: string }): Promise<boolean> {
    const was = await this.files.keyText();
    if (was === null) throw new Error("The Ledger's key note isn't here.");
    const text = await relock(was, secret, way, next);
    if (text === null) return false;
    if (!(await openKey(text, next.secret, next.way))) throw new Error("The new one didn't open the Ledger, so nothing was changed.");
    await this.files.writeKey(text, was);
    return true;
  }

  /** Adds an entry without opening anything: it can be read only once the Ledger is unlocked. */
  async addLocked(e: Sealed, files: Attach[] = []): Promise<void> {
    const key = files.length ? await this.files.key() : null;
    if (files.length && !key) throw new Error("The Ledger's key note is missing, so this can't be saved safely.");
    const receipts = key ? await this.receipts.add(e, files, key.public) : [];
    try {
      await this.files.addSealed(sealedText({ ...e, ...(receipts.length ? { receipts } : {}) }));
      this.onLogged?.(e.date);
    } catch (err) {
      for (const n of receipts) await this.receipts.bin(n);
      throw err;
    }
  }
  /** Throws away a move that was added while locked and hasn't been finished. */
  async dropMove(id: string): Promise<void> {
    for (const m of this.moves.filter((x) => x.s.id === id)) {
      await this.files.dropSealed(m.line);
      for (const n of m.s.receipts ?? []) await this.receipts.bin(n);
    }
    await this.takeSealed();
  }
  private taking: Promise<number> | null = null;
  /** Brings in what was added while locked. Each leaves the waiting list only once it's in its month. */
  async takeSealed(): Promise<number> {
    this.taking ??= this.takeNow().finally(() => (this.taking = null));
    return this.taking;
  }
  private async takeNow(): Promise<number> {
    if (this.mode !== "open") return 0;
    const turn = this.turn;
    const all = await this.files.sealed();
    let n = 0;
    let waiting = 0;
    const moves: { line: string; s: Sealed }[] = [];
    const held: string[] = [];
    for (const { line, json } of all) {
      if (turn !== this.turn) return n;
      const s = readSealed(json);
      const d = this.data();
      const usual = usualAccount(d.rows, d.ix, d.accounts);
      if (!s || !usual) {
        held.push(...(s?.receipts ?? []));
        waiting++;
        continue;
      }
      if (!d.rows.some((r) => r.id === s.id)) {
        const e = s.move ? placeMove(s, d.accounts).entry : place(s, d.payees, usual);
        if (!e) {
          moves.push({ line, s });
          held.push(...(s.receipts ?? []));
          continue;
        }
        await this.put(e, null);
        n++;
      }
      await this.files.dropSealed(line);
    }
    if (turn !== this.turn) return n;
    if (n || waiting !== this.waiting || moves.map((m) => m.line).join() !== this.moves.map((m) => m.line).join()) {
      this.waiting = waiting;
      this.moves = moves;
      this.held = held;
      this.notify();
    }
    return n;
  }

  private fm(text: string): FM {
    const info = getFrontMatterInfo(text.split("\n").filter((l) => !isDamaged(l)).join("\n"));
    if (!info.exists) return {};
    try {
      const v = parseYaml(info.frontmatter) as unknown;
      return v && typeof v === "object" ? (v as FM) : {};
    } catch {
      return {};
    }
  }

  data(): Data {
    if (this.memo) return this.memo;
    const read: Account[] = [];
    const bills: Bill[] = [];
    const goals: Goal[] = [];
    const payslips: Payslip[] = [];
    const lots: Lot[] = [];
    const disposals: Disposal[] = [];
    let presets: Preset[] = [];
    let bankColours = new Map<string, BankColour>();
    const problems: Problem[] = [];
    let cats: Category[] = [];
    let other: OtherBudget[] = [];
    let tagBudgets: TagBudget[] = [];
    let carry: CarryRule[] = [];
    let needs: NeedRule[] = [];
    let notBills: string[] = [];
    let planned: Planned[] = [];
    let rows: Row[] = [];
    for (const [path, text] of [...this.texts].sort((a, b) => a[0].localeCompare(b[0]))) {
      const rel = path.slice(this.folder.length + 1);
      const dir = rel.split("/")[0];
      const name = path.split("/").pop()!.replace(/\.md$/, "");
      const note = (why: string | null) => why && problems.push({ path, line: 0, raw: "", why });
      text.split("\n").forEach((raw, line) => isDamaged(raw) && problems.push({ path, line, raw, why: "a line was damaged and can't be opened" }));
      if (rel === "Budget.md") {
        cats = readBudget(text);
        other = readOther(text);
        tagBudgets = readTagBudgets(text);
        carry = readCarry(text);
        needs = readNeeds(text);
        notBills = readNotBills(text);
      }
      else if (rel === PRESETS_NOTE) presets = readPresets(text);
      else if (rel === BANKS_NOTE) bankColours = readBankColours(text);
      else if (rel === "Planned.md") {
        const r = readPlanned(path, text);
        planned = r.planned;
        problems.push(...r.problems.filter((p) => !isDamaged(p.raw)));
      } else if (dir === SUB.months) {
        const r = readMonth(path, text);
        rows.push(...r.rows);
        problems.push(...r.problems.filter((p) => !isDamaged(p.raw)));
      } else if (dir === SUB.accounts) read.push(accountFrom(path, name, this.fm(text)));
      else if (dir === SUB.bills) {
        const r = billFrom(path, name, this.fm(text));
        if (r.bill) bills.push(r.bill);
        note(r.why);
      } else if (dir === SUB.goals) {
        const r = goalFrom(path, name, this.fm(text));
        if (r.goal) goals.push(r.goal);
        note(r.why);
      } else if (dir === SUB.payslips) {
        const r = payslipFrom(path, this.fm(text));
        if (r.slip) payslips.push(r.slip);
        note(r.why);
      } else if (rel.startsWith(`${SUB.lots}/`)) {
        const r = lotFrom(path, this.fm(text));
        if (r.lot) lots.push(r.lot);
        note(r.why);
      } else if (rel.startsWith(`${SUB.sales}/`)) {
        const r = disposalFrom(path, this.fm(text));
        if (r.disposal) disposals.push(r.disposal);
        note(r.why);
      }
    }
    for (const [path, why] of this.bare) problems.push({ path, line: 0, raw: "", why: `this isn't encrypted yet. ${why}` });
    for (const path of this.shut) problems.push({ path, line: 0, raw: "", why: "this note can't be opened with your key" });
    const d = dedupe(rows);
    rows = d.rows;
    problems.push(...d.problems);
    for (const p of metalProblems(lots, disposals)) problems.push({ path: p.path, line: 0, raw: "", why: p.why });
    // A Metals account is worth what its lots cost, less what's been sold: valued, not added up from entries.
    // Read when asked, so new prices count without reading the notes again.
    for (const a of read) if (a.metals) a.held = (on: string) => heldValue(lots, disposals, on, todayISO(), this.spot());
    const { accounts, why: loose } = joinPots(read);
    for (const l of loose) problems.push({ path: l.account.path, line: 0, raw: "", why: l.why });
    const ix = accountIndex(accounts);
    for (const u of unknownAccounts(rows, ix)) problems.push({ path: u.row.path, line: u.row.line, raw: u.row.raw, why: `there's no account called "${u.name}"` });
    for (const b of bills) {
      for (const n of [b.account, b.kind === "transfer" ? b.to : null]) if (b.active && n && !findAccount(ix, n)) problems.push({ path: b.path, line: 0, raw: "", why: `there's no account called "${n}"` });
    }
    const named = new Set([...rows, ...d.extra].flatMap((x) => x.receipts ?? []).concat(lots.flatMap((l) => l.invoices), this.held).map((n) => n.toLowerCase()));
    const unfiled = this.filing ? [] : this.receipts.files().map((f) => f.name).filter((n) => !named.has(n.toLowerCase()));
    this.memo = { loose: unfiled, accounts, ix, rows, bills, goals, payslips, lots, disposals, presets, bankColours, cats, other, tagBudgets, carry, needs, notBills, planned, payees: payees(rows), problems, extra: d.extra, waiting: this.waiting, moves: this.moves.map((m) => m.s) };
    return this.memo;
  }

  // ── Writing ───────────────────────────────────────────────────────────────

  /** Changes a note's text, or makes the note. `label` null: not something to undo. */
  private async edit(path: string, label: string | null, change: (text: string) => string, fresh = ""): Promise<void> {
    if (!this.isOpen) throw new Error("The Ledger is locked.");
    const turn = this.turn;
    const { before, after } = await this.files.write(path, (t) => change(t ?? fresh));
    this.wrote(turn, path, { before, after }, label);
  }
  /** Holds on to what was just written, unless the Ledger was locked meanwhile. */
  private wrote(turn: number, path: string, r: { before: string | null; after: string | null }, label: string | null, fromPath?: string): void {
    if (turn !== this.turn) return;
    if (r.after === null) this.texts.delete(path);
    else this.texts.set(path, r.after);
    this.memo = null;
    if (label !== null) this.undo.record({ path, ...(fromPath ? { fromPath } : {}), ...r, label }, Date.now());
  }

  private async put(e: Entry, label: string | null): Promise<void> {
    const month = monthOf(e.date);
    await this.edit(this.monthPath(month), label, (t) => (this.mode === "open" ? appendEntry : addEntry)(t, e), newMonthText(month, this.settings().hub));
  }

  /** The public key new receipts are encrypted to; null while the Ledger is plain. */
  private get pub(): string | null {
    return this.files.codec?.public ?? null;
  }
  /** Saves an entry's new receipts and gives all of them names that match it, then writes the entry. */
  private async withFiles(e: Entry, files: Attach[], write: (e: Entry) => Promise<void>): Promise<void> {
    if (!this.isOpen) throw new Error("The Ledger is locked.");
    const were = e.receipts ?? [];
    // Decided once: locked part way through, this mustn't go on to save a plain file.
    const { pub } = this;
    this.filing++;
    let now = were;
    let fresh: string[] = [];
    try {
      if (!pub) now = await this.receipts.match(e, were);
      fresh = await this.receipts.add(e, files, pub);
      const { receipts: _, ...rest } = e;
      const all = [...now, ...fresh];
      await write(all.length ? { ...rest, receipts: all } : rest);
    } catch (err) {
      // An entry moving to another month may have got as far as being in both.
      const used = this.linked();
      for (const n of fresh) if (!used.has(n)) await this.receipts.bin(n);
      if (!now.some((n, i) => n !== were[i] && used.has(n))) await this.receipts.unmatch(were, now);
      throw err;
    } finally {
      this.filing--;
    }
  }
  /** Deletes receipts, unless another entry names them too. */
  private async dropReceipts(names: string[]): Promise<void> {
    const used = this.linked();
    for (const n of names) if (!used.has(n)) await this.receipts.bin(n);
  }
  private linked(): Set<string> {
    const d = this.data();
    return new Set([...d.rows, ...d.extra].flatMap((r) => r.receipts ?? []).concat(d.lots.flatMap((l) => l.invoices), this.held));
  }
  readReceipt = (name: string): Promise<ArrayBuffer | null> => this.receipts.read(name, this.files.codec);
  /** When a receipt's file was last changed; null when it isn't on this device. */
  receiptTime = (name: string): number | null => this.receipts.find(name)?.stat.mtime ?? null;
  async dropLoose(name: string): Promise<void> {
    await this.dropReceipts([name]);
    this.notify();
  }
  /** In a plain Ledger: receipts still under a code, or whose file was renamed but the entry wasn't told. */
  private async settlePlain(): Promise<void> {
    const loose = [...this.data().loose];
    const found = (r: Row) => r.receipts!.map((n) => {
      const i = this.receipts.find(n) ? -1 : loose.findIndex((l) => extOf(l) === extOf(n) && isMatching(r, l));
      return i < 0 ? n : loose.splice(i, 1)[0];
    });
    const work = this.data().rows.filter((r) => r.receipts).map((r) => ({ r, now: found(r) })).filter(({ r, now }) => now.some((n, i) => n !== r.receipts![i] || (isCoded(n) && this.receipts.find(n))));
    // A lot's invoices, still under the codes they had while encrypted.
    const lots = this.data().lots.filter((l) => l.invoices.some((n) => isCoded(n) && this.receipts.find(n)));
    if (!work.length && !lots.length) return;
    await this.alone(async () => {
      for (const { r, now } of work) {
        const receipts = await this.receipts.match(r, now);
        await this.edit(r.path, null, (t) => changeEntry(t, r, { ...r, receipts }));
      }
      for (const l of lots) {
        const invoices = await this.receipts.match(invoiceNamed(l), l.invoices);
        await this.setProps(l.path, { invoices: invoices.map((n) => `[[${n}]]`) }, null);
      }
      this.receipts.forget();
    });
    this.memo = null;
  }
  /** Sees to receipts left half done: plain in an encrypted Ledger, or the other way about. */
  private async settleReceipts(): Promise<void> {
    const codec = this.files.codec;
    if (!this.isOpen) return;
    if (!codec) return this.settlePlain();
    if (!this.receipts.uncoded().length) return;
    await this.alone(async () => {
      for (const f of this.receipts.uncoded()) {
        const { path } = f;
        try {
          await this.receipts.encrypt(f, codec, (from, to) => this.relink(from, to));
          this.bare.delete(path);
        } catch (e) {
          this.bare.set(path, (e as Error).message);
        }
      }
    });
    this.memo = null;
  }
  /** Changes a receipt's name in whichever entry has it. */
  private async relink(from: string, to: string): Promise<void> {
    const d = this.data();
    for (const r of [...d.rows, ...d.extra].filter((x) => x.receipts?.includes(from))) {
      await this.edit(r.path, null, (t) => changeEntry(t, r, { ...r, receipts: r.receipts!.map((n) => (n === from ? to : n)) }));
    }
    for (const l of d.lots.filter((x) => x.invoices.includes(from))) await this.setProps(l.path, { invoices: l.invoices.map((n) => `[[${n === from ? to : n}]]`) }, null);
  }

  async add(e: Entry, files: Attach[] = []): Promise<void> {
    const label = `add ${e.what || "entry"}`;
    await this.withFiles(e, files, (x) => this.put(x, label));
    // Something spent after all: that day's "nothing spent" goes.
    if (!isNoSpend(e)) for (const r of this.data().rows.filter((x) => x.date === e.date && isNoSpend(x))) await this.edit(r.path, label, (t) => changeEntry(t, r, null));
    this.notify();
    if (!isPosted(e)) this.onLogged?.(e.date);
  }
  /** Changes the category, account or name of several entries as one step. A move keeps its category. */
  async changeMany(rows: Row[], patch: { category?: string; account?: string; what?: string }): Promise<number> {
    const label = `change ${rows.length} entr${rows.length === 1 ? "y" : "ies"}`;
    const next = (r: Row): Entry => {
      const { path: _p, line: _l, raw: _r, ...e } = r;
      return { ...e, ...(patch.what ? { what: patch.what } : {}), ...(patch.account ? { account: patch.account } : {}), ...(patch.category && !r.to ? { category: patch.category } : {}) };
    };
    const changed = rows.filter((r) => entryLine(next(r)) !== entryLine(r));
    // A plain Ledger names receipts after their entry, so those are renamed with it, one at a time.
    const named = changed.filter((r) => r.receipts?.length && !this.pub && patch.what);
    for (const r of named) await this.change(r, next(r));
    const rest = changed.filter((r) => !named.includes(r));
    for (const path of new Set(rest.map((r) => r.path))) {
      await this.edit(path, label, (t) => rest.filter((r) => r.path === path).reduce((s, r) => changeEntry(s, r, next(r)), t));
    }
    this.notify();
    return changed.length;
  }
  /** Saves a split purchase: `old` are its parts as they were (none when it's new), `next` what they are now. */
  async saveSplit(old: Row[], next: Entry[], files: Attach[] = []): Promise<void> {
    const label = `edit ${next[0]?.what || "entry"}`;
    for (const [i, e] of next.entries()) {
      const was = old.find((r) => r.id === e.id);
      const extra = i === 0 ? files : [];
      if (was) await this.change(was, e, extra);
      else await this.withFiles(e, extra, (x) => this.put(x, label));
    }
    for (const r of old.filter((x) => !next.some((e) => e.id === x.id))) await this.remove(r);
    this.notify();
  }
  /** Logs a day with nothing spent, so it counts as a day logged. */
  async nothingSpent(date = todayISO()): Promise<void> {
    const d = this.data();
    if (loggedOn(d.rows, date)) throw new Error("Something's already logged that day.");
    const account = usualAccount(d.rows, d.ix, d.accounts);
    if (!account) throw new Error("Add an account first.");
    await this.put({ date, amount: 0, what: NO_SPEND, category: NO_SPEND, account, to: null, for: "", note: "", id: newId() }, "log nothing spent");
    this.notify();
    this.onLogged?.(date);
  }
  /** Changes an entry; a new date in another month moves its line to that month's note. */
  async change(row: Row, next: Entry, files: Attach[] = []): Promise<void> {
    const label = `edit ${next.what || "entry"}`;
    await this.withFiles(next, files, async (e) => {
      if (this.monthPath(monthOf(e.date)) === row.path || monthOf(e.date) === monthOf(row.date)) return this.edit(row.path, label, (t) => changeEntry(t, row, e));
      // Added before it's removed: if the second write fails there are two copies to see, not none.
      await this.put(e, label);
      await this.edit(row.path, label, (t) => changeEntry(t, row, null));
    });
    await this.dropReceipts((row.receipts ?? []).filter((n) => !next.receipts?.includes(n)));
    this.notify();
  }
  async remove(row: Row): Promise<void> {
    await this.edit(row.path, `delete ${row.what || "entry"}`, (t) => changeEntry(t, row, null));
    await this.dropReceipts(row.receipts ?? []);
    this.notify();
  }
  /** Takes out second copies of postings two devices both made. */
  async tidy(): Promise<number> {
    const extra = this.data().extra;
    // From the bottom up, so the line numbers above still hold.
    for (const r of [...extra].sort((a, b) => b.line - a.line)) await this.edit(r.path, "tidy duplicates", (t) => changeEntry(t, r, null));
    this.notify();
    return extra.length;
  }

  /** Pays you back from the joint account for these purchases: one transfer, and each marked settled. */
  async settle(rows: Row[], from: string, to: string, date = todayISO()): Promise<number> {
    const total = rows.reduce((s, r) => s - r.amount, 0);
    if (total <= 0) throw new Error("There's nothing to pay back.");
    const label = "settling up";
    const what = rows.length === 1 ? `Settle up: ${rows[0].what}` : `Settle up: ${rows.length} purchases`;
    await this.put({ date, amount: total, what, category: TRANSFER, account: from, to, for: "settle", note: "", id: newId() }, label);
    // Found by its text alone: the transfer just added may have moved every line.
    for (const r of rows) {
      await this.edit(r.path, label, (t) => changeEntry(t, { line: -1, raw: r.raw }, { ...r, for: "joint settled" }));
    }
    this.notify();
    return total;
  }

  /** Makes a pot. What goes in comes out of its account, or for `move` false is money new to the Ledger. */
  async addPot(pot: Omit<Account, "path">, amount: number, move: boolean, today = todayISO()): Promise<void> {
    const path = await this.createNote("accounts", pot.name, accountFm({ ...pot, opening: move ? 0 : amount, openingDate: today }));
    const name = path.split("/").pop()!.replace(/\.md$/, "");
    if (move && amount) await this.shift(pot.potOf!, name, amount, `add ${name}`, today);
  }
  /** Moves money between an account and its pot, as part of some other change. */
  async shift(from: string, to: string, amount: number, label: string, today = todayISO()): Promise<void> {
    await this.put({ date: today, amount, what: `To ${to}`, category: TRANSFER, account: from, to, for: "", note: "", id: newId() }, label);
    this.notify();
  }
  /** The bank's figure for an account, pots and all: any difference becomes an Adjustment entry. Returns the difference. */
  async check(a: Account, actual: number, today = todayISO()): Promise<number> {
    const now = whole(a, this.data().accounts, this.data().rows, today);
    if (now === null) throw new Error(`${a.name} hasn't been set up yet.`);
    const diff = actual - now;
    const label = `the balance check on ${a.name}`;
    if (diff) await this.put({ date: today, amount: diff, what: "Balance check", category: ADJUSTMENT, account: a.name, to: null, for: "", note: "", id: newId() }, label);
    await this.setProps(a.path, { checked: today }, label);
    this.notify();
    return diff;
  }

  /** Writes properties, leaving the rest of the note alone. */
  private async setProps(path: string, next: FM, label: string | null): Promise<void> {
    if (this.mode === "open") {
      await this.edit(path, label, (text) => {
        const info = getFrontMatterInfo(text);
        const fm = this.fm(text);
        merge(fm, next);
        return `---\n${stringifyYaml(fm)}---\n${info.exists ? text.slice(info.contentStart) : text}`;
      });
      return;
    }
    const f = this.app.vault.getAbstractFileByPath(path);
    if (!this.isOpen) throw new Error("The Ledger is locked.");
    if (!(f instanceof TFile)) throw new Error(`There's no note at ${path}.`);
    const turn = this.turn;
    const before = await this.app.vault.read(f);
    await this.app.fileManager.processFrontMatter(f, (fm: FM) => merge(fm, next));
    this.wrote(turn, path, { before, after: await this.app.vault.read(f) }, label);
  }
  async updateNote(path: string, next: FM, label: string): Promise<void> {
    await this.setProps(path, next, label);
    this.notify();
  }
  async createNote(kind: NoteKind, name: string, fm: FM): Promise<string> {
    const clean = safeName(name);
    if (!clean) throw new Error("It needs a name.");
    const path = normalizePath(`${this.folder}/${SUB[kind]}/${clean}.md`);
    // Two notes with one name would be one account to the entries, whatever the capitals.
    if ([...this.texts.keys()].some((p) => same(p, path)) || (await this.files.exists(path))) throw new Error(`There's already one called ${clean}.`);
    const hub = this.settings().hub;
    await this.edit(path, `add ${clean}`, () => `---\n${yaml(filled({ up: hub ? `[[${hub}]]` : null, ...fm }))}---\n`);
    this.notify();
    return path;
  }
  /** Renames a note. An account's entries name it in plain text, so they are changed with it. */
  async renameNote(path: string, name: string): Promise<string> {
    const clean = safeName(name);
    const old = path.split("/").pop()!.replace(/\.md$/, "");
    if (!this.texts.has(path) || !clean || clean === old) return path;
    const target = normalizePath(`${path.slice(0, path.lastIndexOf("/"))}/${clean}.md`);
    if (!same(target, path) && [...this.texts.keys()].some((p) => same(p, target))) throw new Error(`There's already one called ${clean}.`);
    const isAccount = path.startsWith(`${this.folder}/${SUB.accounts}/`);
    const label = `rename ${old}`;
    const turn = this.turn;
    const text = (await this.files.read(path)) ?? "";
    await this.files.move(path, target);
    if (turn !== this.turn) return target;
    this.texts.delete(path);
    this.wrote(turn, target, { before: text, after: (await this.files.read(target)) ?? text }, label, path);
    // Obsidian changes the links in plain notes itself; it can't see the ones in encrypted notes.
    // A lot's sales link to it by name, for reading; their links follow it in plain notes as well.
    const isLot = path.startsWith(`${this.folder}/${SUB.lots}/`);
    if ((isAccount && this.mode === "open") || isLot) {
      const links = (t: string) => t.replace(/\[\[([^\]|#]+)([^\]]*)\]\]/g, (all, to: string, rest: string) => (same(to.split("/").pop()!, old) ? `[[${clean}${rest}]]` : all));
      for (const [p, t] of [...this.texts]) if (links(t) !== t) await this.edit(p, label, links);
    }
    if (isAccount) {
      const now = (n: string) => (same(n, old) ? clean : n);
      for (const month of new Set(this.data().rows.filter((r) => same(r.account, old) || (r.to && same(r.to, old))).map((r) => r.path))) {
        await this.edit(month, label, (t) =>
          readMonth(month, t).rows.reduce((s, r) => {
            if (!same(r.account, old) && !(r.to && same(r.to, old))) return s;
            return changeEntry(s, r, { ...r, account: now(r.account), to: r.to && now(r.to) });
          }, t),
        );
      }
    }
    this.notify();
    return target;
  }
  /** Moves a note to the bin. Undo writes it back. */
  async trashNote(path: string, label = `delete ${path.split("/").pop()!.replace(/\.md$/, "")}`): Promise<void> {
    if (!this.isOpen) throw new Error("The Ledger is locked.");
    const turn = this.turn;
    const before = await this.files.read(path);
    await this.files.bin(path);
    this.wrote(turn, path, { before, after: null }, before === null ? null : label);
    this.notify();
  }
  // ── Precious metals ───────────────────────────────────────────────────────

  /** A name not taken in a folder: the name itself, or with (2), (3) and so on after it. */
  private async freeName(kind: NoteKind, name: string): Promise<string> {
    const base = safeName(name);
    for (let n = 1; ; n++) {
      const pick = n === 1 ? base : `${base} (${n})`;
      const path = normalizePath(`${this.folder}/${SUB[kind]}/${pick}.md`);
      if (![...this.texts.keys()].some((p) => same(p, path)) && !(await this.files.exists(path))) return pick;
    }
  }
  /** The Metals account, made the first time a lot is added: lots count in net worth through it. */
  private async metalsAccount(): Promise<string> {
    const have = this.data().accounts.find((a) => a.metals && !a.closed);
    if (have) return have.name;
    const taken = (n: string) => this.data().accounts.some((a) => same(a.name, n));
    const name = !taken("Metals") ? "Metals" : !taken("Precious metals") ? "Precious metals" : `Metals ${newId()}`;
    await this.createNote("accounts", name, accountFm({ bank: "", group: "Investment", owner: "me", typed: true, metals: true, values: [], opening: null, openingDate: null, rate: 0, spendable: false, closed: false, checked: null, agreed: [], potOf: null }));
    return name;
  }
  /**
   * Saves a lot's new invoice files, gives every one a name that matches the lot (unless encrypted:
   * those keep their codes), then writes the lot. If writing fails, files made for it go again.
   */
  private async withInvoices(l: Omit<Lot, "path">, files: Attach[], write: (l: Omit<Lot, "path">) => Promise<void>): Promise<void> {
    if (!this.isOpen) throw new Error("The Ledger is locked.");
    const { pub } = this;
    const named = invoiceNamed(l);
    const were = l.invoices;
    this.filing++;
    let now = were;
    let fresh: string[] = [];
    try {
      if (!pub) now = await this.receipts.match(named, were);
      fresh = await this.receipts.add(named, files, pub);
      await write({ ...l, invoices: [...now, ...fresh] });
    } catch (err) {
      const used = this.linked();
      for (const n of fresh) if (!used.has(n)) await this.receipts.bin(n);
      if (!now.some((n, i) => n !== were[i] && used.has(n))) await this.receipts.unmatch(were, now);
      throw err;
    } finally {
      this.filing--;
    }
  }
  /** The move that paid for a lot: from an account into the Metals account, so it isn't spending. */
  private paymentOf = (l: Omit<Lot, "path">, from: string, to: string, id = newId()): Entry => ({ date: l.date, amount: l.pricePaidTotal, what: l.product, category: TRANSFER, account: from, to, for: "", note: "", id });

  /**
   * Adds a lot, its invoices, and (when `paidFrom` is given) the move that paid for it, as one step to
   * undo. Nothing is corrected: anything that doesn't add up is refused, field by field.
   */
  async addLot(lot: Omit<Lot, "path" | "id" | "payment"> & { id?: string }, opts: { files?: Attach[]; paidFrom?: string | null } = {}, today = todayISO()): Promise<Lot> {
    const full: Omit<Lot, "path"> = { ...lot, id: lot.id || newId(), payment: null };
    const p = checkLot(full, today);
    if (opts.paidFrom && !findAccount(this.data().ix, opts.paidFrom)) p.paidFrom = `There's no account called ${opts.paidFrom}.`;
    if (Object.keys(p).length) throw new MetalProblems(p);
    if (this.data().lots.some((l) => l.id === full.id)) throw new Error(`There's already a lot with the id ${full.id}.`);
    if (opts.paidFrom) full.payment = newId();
    let path = "";
    let saved = full;
    await this.withInvoices(full, opts.files ?? [], async (x) => {
      saved = x;
      path = await this.createNote("lots", await this.freeName("lots", lotName(x)), lotFm(x));
    });
    // After the lot, so the step to undo is named after it.
    const account = await this.metalsAccount();
    if (opts.paidFrom) await this.put(this.paymentOf(full, opts.paidFrom, account, full.payment!), `add ${full.product}`);
    this.notify();
    return { ...saved, path };
  }
  /**
   * Changes a lot. A lot is the record of a purchase, so this is for putting a mistake right. With sales
   * against it, it can't hold fewer items than were sold, or be bought after the first of them. Its
   * payment follows: changed with it, added, or taken away (`paidFrom` null). Undefined leaves it be.
   */
  async updateLot(lot: Lot, next: Omit<Lot, "path" | "id" | "payment">, opts: { files?: Attach[]; paidFrom?: string | null } = {}, today = todayISO()): Promise<Lot> {
    const d = this.data();
    const full: Omit<Lot, "path"> = { ...next, id: lot.id, payment: lot.payment };
    const p = checkLot(full, today);
    const sales = disposalsOf(lot, d.disposals);
    const sold = sales.reduce((s, x) => s + x.quantity, 0);
    if (!p.quantity && full.quantity < sold) p.quantity = `${sold} of these have been sold already.`;
    const first = sales.map((x) => x.date).sort()[0];
    if (!p.date && first && full.date > first) p.date = `It was sold from on ${first}, before that.`;
    if (opts.paidFrom && !findAccount(d.ix, opts.paidFrom)) p.paidFrom = `There's no account called ${opts.paidFrom}.`;
    if (Object.keys(p).length) throw new MetalProblems(p);
    const paid = lot.payment ? d.rows.find((r) => r.id === lot.payment) ?? null : null;
    const from = opts.paidFrom === undefined ? (paid?.account ?? null) : opts.paidFrom;
    if (!from) full.payment = null;
    else if (!paid) full.payment = newId();
    const dropped = lot.invoices.filter((n) => !next.invoices.includes(n));
    let path = lot.path;
    const label = `change ${full.product}`;
    await this.withInvoices(full, opts.files ?? [], async (x) => {
      if (lotName(x) !== lotName(lot)) path = await this.renameNote(path, await this.freeName("lots", lotName(x)));
      await this.setProps(path, lotFm(x), label);
      full.invoices = x.invoices;
    });
    const account = from ? await this.metalsAccount() : "";
    if (paid && !from) await this.edit(paid.path, label, (t) => changeEntry(t, paid, null));
    else if (paid && from) {
      const { path: _p, line: _l, raw: _r, ...was } = paid;
      const e: Entry = { ...was, ...this.paymentOf(full, from, paid.to ?? account, paid.id) };
      if (monthOf(e.date) === monthOf(paid.date)) await this.edit(paid.path, label, (t) => changeEntry(t, paid, e));
      else {
        await this.edit(paid.path, label, (t) => changeEntry(t, paid, null));
        await this.put(e, label);
      }
    } else if (from) await this.put(this.paymentOf(full, from, account, full.payment!), label);
    await this.dropReceipts(dropped);
    this.notify();
    return { ...full, path };
  }
  /**
   * Deletes a lot with its invoices and the move that paid for it, as one step to undo; unless a sale
   * draws from it: those go first, so no sale is left without its lot.
   */
  async deleteLot(lot: Lot): Promise<void> {
    const d = this.data();
    const sales = disposalsOf(lot, d.disposals);
    if (sales.length) throw new Error(`${sales.length} sale${sales.length === 1 ? " draws" : "s draw"} from this lot. Delete ${sales.length === 1 ? "it" : "them"} first.`);
    const label = `delete ${lot.product}`;
    await this.trashNote(lot.path, label);
    const paid = lot.payment ? d.rows.find((r) => r.id === lot.payment) : undefined;
    if (paid) await this.edit(paid.path, label, (t) => changeEntry(t, paid, null));
    await this.dropReceipts(lot.invoices);
    this.notify();
  }
  /** Gives a bank a colour, or takes it off (null). */
  async setBankColour(bank: string, colour: BankColour | null): Promise<void> {
    await this.edit(`${this.folder}/${BANKS_NOTE}`, colour ? `make ${bank} ${colour}` : `take the colour off ${bank}`, (t) => withBankColour(t, bank, colour), this.pageText("Banks", "A colour for each bank, shown in Worth. Tap a bank's name there to change it."));
    this.notify();
  }
  /** Saves one of your own presets, in place of any with the same product name. */
  async savePreset(preset: Preset): Promise<void> {
    await this.edit(`${this.folder}/${PRESETS_NOTE}`, `save the preset ${preset.product}`, (t) => withPreset(t, preset));
    this.notify();
  }
  async deletePreset(product: string): Promise<void> {
    await this.edit(`${this.folder}/${PRESETS_NOTE}`, `delete the preset ${product}`, (t) => withoutPreset(t, product));
    this.notify();
  }
  /**
   * Records a sale: one note for each lot it draws from, sharing one sale id, and (with `paidInto`) the
   * move the money came in by, from the Metals account. Saved as one step to undo. Every part is checked
   * before anything is written, so a sale is saved whole or not at all. With `replacing`, it takes the
   * place of that sale: checked as if that one weren't there, and that one's notes and move go.
   */
  async addSale(sale: { date: string; buyer: string; notes: string }, parts: { lotId: string; quantity: number; proceedsTotal: number; fees: number }[], opts: { paidInto?: string | null; replacing?: string } = {}, today = todayISO()): Promise<Disposal[]> {
    if (!parts.length) throw new MetalProblems({ parts: "Sell at least one item from a purchase." });
    const d = this.data();
    const old = opts.replacing ? d.disposals.filter((x) => x.sale === opts.replacing) : [];
    if (opts.replacing && !old.length) throw new Error("That sale isn't there any more.");
    const others = d.disposals.filter((x) => !old.includes(x));
    if (opts.paidInto && !findAccount(d.ix, opts.paidInto)) throw new MetalProblems({ paidInto: `There's no account called ${opts.paidInto}.` });
    const saleId = newId();
    const payment = opts.paidInto ? newId() : null;
    const made: Omit<Disposal, "path">[] = [];
    for (const [i, part] of parts.entries()) {
      const next: Omit<Disposal, "path"> = { id: `${saleId}-${i + 1}`, sale: saleId, date: sale.date, buyer: sale.buyer, notes: sale.notes, payment, ...part };
      const lot = d.lots.find((l) => l.id === part.lotId);
      // Parts already in this sale count against the lot too.
      const p = checkDisposal(next, lot, [...others, ...made.map((m) => ({ ...m, path: "" }))], today);
      if (Object.keys(p).length) throw new MetalProblems(Object.fromEntries(Object.entries(p).map(([k, v]) => [`${i}.${k}`, `${lot?.product ?? "Lot"}: ${v}`])));
      made.push(next);
    }
    const label = `${opts.replacing ? "change" : "record"} a sale`;
    if (old.length) await this.dropSale(old, label);
    const out: Disposal[] = [];
    for (const m of made) {
      const lot = d.lots.find((l) => l.id === m.lotId)!;
      const lotNote = lot.path.split("/").pop()!.replace(/\.md$/, "");
      out.push({ ...m, path: await this.createNote("sales", await this.freeName("sales", disposalName(m, lot)), disposalFm(m, lotNote)) });
    }
    if (opts.paidInto && payment) {
      const account = await this.metalsAccount();
      const first = d.lots.find((l) => l.id === parts[0].lotId)!;
      await this.put({ date: sale.date, amount: made.reduce((s, m) => s + m.proceedsTotal, 0), what: `Sold ${first.product}`, category: TRANSFER, account, to: opts.paidInto, for: "", note: "", id: payment }, label);
    }
    this.notify();
    return out;
  }
  /** A sale's notes and the move its money came in by. */
  private async dropSale(parts: Disposal[], label: string): Promise<void> {
    for (const x of parts) await this.trashNote(x.path, label);
    const pay = parts.find((x) => x.payment)?.payment;
    const row = pay ? this.data().rows.find((r) => r.id === pay) : undefined;
    if (row) await this.edit(row.path, label, (t) => changeEntry(t, row, null));
  }
  /** Deletes every part of a sale, and the move its money came in by, as one step to undo. */
  async deleteSale(saleId: string): Promise<void> {
    const parts = this.data().disposals.filter((x) => x.sale === saleId);
    if (!parts.length) throw new Error("That sale isn't there.");
    await this.dropSale(parts, "delete a sale");
    this.notify();
  }

  /** Changes a line that couldn't be read, or takes it out; or a whole note's text, when it isn't one line. */
  async fix(path: string, at: { line: number; raw: string } | null, next: string | null): Promise<void> {
    await this.edit(path, "fix a note", (t) => (at ? replaceLine(t, at, next) : (next ?? t)));
    this.notify();
  }
  textOf = (path: string): string => this.texts.get(path) ?? "";

  /** Sets a tag's budget, or with null takes it away. */
  async setTagBudget(tag: string, budget: number | null): Promise<void> {
    await this.edit(this.budgetPath, `budget for #${tag}`, (t) => setTagBudget(t, tag, budget), this.pageText("Budget", "What each category may take a month: yours, and the joint account's."));
    this.notify();
  }
  /** The categories with the budgets they had in that month. */
  catsAt = (month: string): Category[] => withCarried(this.plainCatsAt(month), this.carriedAt(month));
  /** The month's budgets as set, without anything carried in. */
  plainCatsAt = (month: string): Category[] => budgetAt(month, this.data().cats, this.data().other);
  private carryMemo: { of: Data; months: Map<string, Map<string, Carried>> } | null = null;
  /** What each carrying category brings into the month, by lower-case name. */
  carriedAt(month: string): Map<string, Carried> {
    const d = this.data();
    if (this.carryMemo?.of !== d) this.carryMemo = { of: d, months: new Map() };
    let m = this.carryMemo.months.get(month);
    if (!m) {
      m = carriedInto(month, d.carry, d.rows, d.ix, this.plainCatsAt);
      this.carryMemo.months.set(month, m);
    }
    return m;
  }
  /** Puts the goals in this order, as one step to undo. */
  /** Agrees a statement: the account's entries up to its last day add up to what it says. */
  async agree(a: Account, date: string, balance: number): Promise<void> {
    const list = [...a.agreed.filter((x) => x.date !== date), { date, balance }].sort((x, y) => x.date.localeCompare(y.date));
    await this.setProps(a.path, { agreed: list.map((x) => `${x.date} ${plainMoney(x.balance)}`) }, `agree ${a.name}'s statement`);
    this.notify();
  }
  /** The agreed statement an entry falls in, if it does. */
  agreedFor(r: { date: string; account: string; to: string | null }): { account: string; date: string } | null {
    const d = this.data();
    return agreedFor(r, d.ix, (a) => a.agreed);
  }
  async orderGoals(goals: Goal[]): Promise<void> {
    for (const [i, g] of goals.entries()) if (g.order !== i + 1) await this.setProps(g.path, { order: i + 1 }, "the order of the goals");
    this.notify();
  }
  /** Spending that repeats, but isn't to be offered as a bill again. */
  async notABill(what: string): Promise<void> {
    await this.edit(this.budgetPath, `not a bill: ${what}`, (t) => addNotBill(t, what), this.pageText("Budget", "What each category may take a month: yours, and the joint account's."));
    this.notify();
  }
  /** Budgets for one month only; `back`: that category goes back to the usual budget that month. */
  async saveMonthBudget(month: string, changes: { category: string; mine: number | null; joint: number | null; back: boolean }[]): Promise<void> {
    await this.edit(this.budgetPath, `the budget for ${month}`, (t) => changes.reduce((x, c) => setMonth(x, month, c.category, c.mine, c.joint, c.back), t), this.pageText("Budget", "What each category may take a month: yours, and the joint account's."));
    this.notify();
  }
  /** Saves the categories. Earlier months keep the budgets they had. `carry`: how each one carries over. */
  async saveBudget(cats: Category[], label = "edit the budget", renames: [string, string][] = [], carry: { category: string; mode: CarryMode | null; was?: string }[] = [], needs: { category: string; is: NeedKind | null; was?: string }[] = []): Promise<void> {
    const before = this.data().cats;
    const first = this.data().rows.reduce<string | null>((m, r) => (!m || r.date < m ? r.date : m), null);
    const month = monthOf(todayISO());
    await this.edit(this.budgetPath, label, (t) => setNeeds(setCarry(writeBudget(keepPast(t, before, cats, month, first && monthOf(first), renames), cats), carry, month), needs), this.pageText("Budget", "What each category may take a month: yours, and the joint account's."));
    this.notify();
  }
  /** Main categories renamed: past entries, bills and planned costs follow, as one step to undo. */
  async renameCategories(renames: [string, string][], label = "edit the budget"): Promise<number> {
    const moved = renames.filter(([a, b]) => a && b && a !== b);
    if (!moved.length) return 0;
    let n = 0;
    const d = this.data();
    for (const month of new Set(d.rows.filter((r) => recategorise(r.category, moved) !== null).map((r) => r.path))) {
      await this.edit(month, label, (t) =>
        readMonth(month, t).rows.reduce((s, r) => {
          const c = recategorise(r.category, moved);
          if (c === null) return s;
          n++;
          return changeEntry(s, r, { ...r, category: c });
        }, t),
      );
    }
    for (const b of d.bills) {
      const c = recategorise(b.category, moved);
      if (c !== null) {
        await this.setProps(b.path, { category: c }, label);
        n++;
      }
    }
    if (d.planned.some((p) => recategorise(p.category, moved) !== null)) {
      await this.edit(this.plannedPath, label, (t) =>
        readPlanned(this.plannedPath, t).planned.reduce((s, p) => {
          const c = recategorise(p.category, moved);
          if (c === null) return s;
          n++;
          return replaceLine(s, p, plannedLine({ ...p, category: c }));
        }, t),
      );
    }
    this.notify();
    return n;
  }
  async addPlanned(p: Omit<Planned, "line" | "raw">): Promise<void> {
    if (!isMonth(p.when) && !/^\d{4}-\d{2}-\d{2}$/.test(p.when)) throw new Error("Pick a month.");
    await this.edit(this.plannedPath, `plan ${p.what}`, (t) => addPlanned(t, p), this.pageText("Planned", "One-off costs still to come. They show in the months ahead until they're done."));
    this.notify();
  }
  async changePlanned(p: Planned, next: Omit<Planned, "line" | "raw"> | null): Promise<void> {
    await this.edit(this.plannedPath, next ? `edit ${p.what}` : `delete ${p.what}`, (t) => replaceLine(t, p, next && plannedLine(next)));
    this.notify();
  }
  private pageText(title: string, words: string): string {
    const hub = this.settings().hub;
    return `---\n${hub ? `up: "[[${hub}]]"\n` : ""}type: ledger-${title.toLowerCase()}\n---\n# ${title}\n\n${words}\n`;
  }

  /**
   * Posts every bill that has fallen due. Two devices may both do it: the entry's ID is the same on
   * each, so it is only counted once, and one already here (through Sync) isn't written again. Not
   * on the undo list, since it would only be posted again: delete the entry instead.
   */
  async postDue(today = todayISO()): Promise<number> {
    if (this.posting || this.loading || !this.isOpen || !this.settings().postBills) return 0;
    this.posting = true;
    let n = 0;
    try {
      for (const b of this.data().bills) {
        const dates = due(b, today);
        if (!dates.length) continue;
        for (const date of dates) {
          const e = posting(b, date);
          if (this.data().rows.some((r) => r.id === e.id)) continue;
          await this.put(e, null);
          n++;
        }
        await this.setProps(b.path, { "last posted": dates[dates.length - 1] }, null);
      }
    } finally {
      this.posting = false;
    }
    if (n) this.notify();
    return n;
  }
  /** Passes over a bill's next date without an entry. */
  async skip(b: Bill, date: string): Promise<void> {
    await this.updateNote(b.path, { "last posted": date }, `skip ${b.name}`);
  }
  /** For a new or restarted bill: nothing before today is posted. */
  static freshStart = (today = todayISO()): string => addDays(today, -1);

  // ── Undo ──────────────────────────────────────────────────────────────────

  undoLabel(): string | null {
    const s = this.undo.peek();
    return s ? stepLabel(s) : null;
  }
  async undoLast(): Promise<{ label: string; done: number; skipped: string[] } | null> {
    const step = this.undo.pop();
    if (!step) return null;
    const skipped: string[] = [];
    let done = 0;
    const turn = this.turn;
    for (const e of [...step.entries].reverse()) {
      const act = undoAction(e, await this.files.read(e.path));
      if (act.kind === "skip") {
        skipped.push(`${e.path.split("/").pop()!.replace(/\.md$/, "")} (${act.why})`);
        continue;
      }
      done++;
      let path = e.path;
      if (act.kind === "trash") await this.files.bin(path);
      else {
        if (act.renameTo && !(await this.files.exists(act.renameTo))) {
          await this.files.move(path, act.renameTo);
          path = act.renameTo;
        }
        await this.files.write(path, () => act.text);
      }
      if (turn !== this.turn) break;
      this.texts.delete(e.path);
      if (act.kind === "restore") this.texts.set(path, act.text);
    }
    this.memo = null;
    if (turn === this.turn) await this.receipts.afterUndo(this.linked());
    this.notify();
    return { label: step.entries[0].label, done, skipped };
  }
}
