// The ledger's notes, held as text and read from that text: what a write returns is what is shown
// next, so nothing waits for Obsidian's cache. Every change goes to a note and only the lines or
// properties it means to change are touched.

import { App, TAbstractFile, TFile, getFrontMatterInfo, normalizePath, parseYaml } from "obsidian";
import { Account, Accounts, ADJUSTMENT, TRANSFER, accountIndex, balance, findAccount, unknownAccounts } from "./ledger";
import { Bill, due, posting } from "./bills";
import { Goal } from "./goals";
import { FM, accountFrom, billFrom, filled, goalFrom, merge } from "./records";
import { Category, Entry, Planned, Problem, Row, addEntry, addPlanned, changeEntry, dedupe, newMonthText, plannedLine, readBudget, readMonth, readPlanned, replaceLine, same, writeBudget } from "./table";
import { Payee, payees } from "./payees";
import { addDays, isMonth, monthOf, todayISO } from "./dates";
import { notesIn } from "./notesIn";
import { yaml } from "./yaml";
import { UndoStack, stepLabel, undoAction } from "./undo";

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
  cats: Category[];
  planned: Planned[];
  payees: Payee[];
  /** Lines and notes that couldn't be read, or name an account with no note. */
  problems: Problem[];
  /** Entries posted twice by two devices: counted once, and safe to remove. */
  extra: Row[];
}

const SUB = { months: "Transactions", accounts: "Accounts", bills: "Bills", goals: "Goals" } as const;
export type NoteKind = "accounts" | "bills" | "goals";

/** Characters a file name can't have on any platform Obsidian runs on, and the arrow transfers use. */
export const safeName = (s: string): string => s.replace(/[\\/:*?"<>|#^[\]→]/g, " ").replace(/->/g, " ").replace(/\s+/g, " ").trim();
export const newId = (): string => Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, "0");

export class LedgerStore {
  private texts = new Map<string, string>();
  private memo: Data | null = null;
  private listeners = new Set<() => void>();
  private posting = false;
  ready = false;
  readonly undo = new UndoStack();

  constructor(private app: App, private settings: () => StoreSettings) {}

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
    return this.texts.size > 0;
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
    const texts = new Map<string, string>();
    await Promise.all(notesIn(this.app, this.folder).map(async (f) => texts.set(f.path, await this.app.vault.cachedRead(f))));
    this.texts = texts;
    this.ready = true;
    this.notify();
  }
  /** A note in the folder changed: by hand, through Sync, or by us. */
  async fileChanged(f: TAbstractFile): Promise<void> {
    if (!this.ready || !(f instanceof TFile) || !this.inFolder(f.path)) return;
    const text = await this.app.vault.read(f);
    if (this.texts.get(f.path) === text) return;
    this.texts.set(f.path, text);
    this.notify();
  }
  fileGone(path: string): void {
    if (this.texts.delete(path)) this.notify();
  }

  private fm(text: string): FM {
    const info = getFrontMatterInfo(text);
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
    const accounts: Account[] = [];
    const bills: Bill[] = [];
    const goals: Goal[] = [];
    const problems: Problem[] = [];
    let cats: Category[] = [];
    let planned: Planned[] = [];
    let rows: Row[] = [];
    for (const [path, text] of [...this.texts].sort((a, b) => a[0].localeCompare(b[0]))) {
      const rel = path.slice(this.folder.length + 1);
      const dir = rel.split("/")[0];
      const name = path.split("/").pop()!.replace(/\.md$/, "");
      const note = (why: string | null) => why && problems.push({ path, line: 0, raw: "", why });
      if (rel === "Budget.md") cats = readBudget(text);
      else if (rel === "Planned.md") {
        const r = readPlanned(path, text);
        planned = r.planned;
        problems.push(...r.problems);
      } else if (dir === SUB.months) {
        const r = readMonth(path, text);
        rows.push(...r.rows);
        problems.push(...r.problems);
      } else if (dir === SUB.accounts) accounts.push(accountFrom(path, name, this.fm(text)));
      else if (dir === SUB.bills) {
        const r = billFrom(path, name, this.fm(text));
        if (r.bill) bills.push(r.bill);
        note(r.why);
      } else if (dir === SUB.goals) {
        const r = goalFrom(path, name, this.fm(text));
        if (r.goal) goals.push(r.goal);
        note(r.why);
      }
    }
    const d = dedupe(rows);
    rows = d.rows;
    problems.push(...d.problems);
    const ix = accountIndex(accounts);
    for (const u of unknownAccounts(rows, ix)) problems.push({ path: u.row.path, line: u.row.line, raw: u.row.raw, why: `there's no account called "${u.name}"` });
    for (const b of bills) {
      for (const n of [b.account, b.kind === "transfer" ? b.to : null]) if (b.active && n && !findAccount(ix, n)) problems.push({ path: b.path, line: 0, raw: "", why: `there's no account called "${n}"` });
    }
    this.memo = { accounts, ix, rows, bills, goals, cats, planned, payees: payees(rows), problems, extra: d.extra };
    return this.memo;
  }

  // ── Writing ───────────────────────────────────────────────────────────────

  private file(path: string): TFile | null {
    const f = this.app.vault.getAbstractFileByPath(path);
    return f instanceof TFile ? f : null;
  }
  private async ensureFolder(path: string): Promise<void> {
    let at = "";
    for (const part of path.split("/")) {
      at = at ? `${at}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(at)) await this.app.vault.createFolder(at);
    }
  }

  /** Changes a note's text, or makes the note. `label` null: not something to undo. */
  private async edit(path: string, label: string | null, change: (text: string) => string, fresh = ""): Promise<void> {
    const f = this.file(path);
    let before: string | null = null;
    let after: string;
    if (f) {
      after = await this.app.vault.process(f, (t) => {
        before = t;
        return change(t);
      });
    } else {
      after = change(fresh);
      await this.ensureFolder(path.slice(0, path.lastIndexOf("/")));
      await this.app.vault.create(path, after);
    }
    this.texts.set(path, after);
    this.memo = null;
    if (label !== null) this.undo.record({ path, before, after, label }, Date.now());
  }

  private async put(e: Entry, label: string | null): Promise<void> {
    const month = monthOf(e.date);
    await this.edit(this.monthPath(month), label, (t) => addEntry(t, e), newMonthText(month, this.settings().hub));
  }

  async add(e: Entry): Promise<void> {
    await this.put(e, `add ${e.what || "entry"}`);
    this.notify();
  }
  /** Changes an entry; a new date in another month moves its line to that month's note. */
  async change(row: Row, e: Entry): Promise<void> {
    const label = `edit ${e.what || "entry"}`;
    if (this.monthPath(monthOf(e.date)) === row.path || monthOf(e.date) === monthOf(row.date)) await this.edit(row.path, label, (t) => changeEntry(t, row, e));
    else {
      // Added before it's removed: if the second write fails there are two copies to see, not none.
      await this.put(e, label);
      await this.edit(row.path, label, (t) => changeEntry(t, row, null));
    }
    this.notify();
  }
  async remove(row: Row): Promise<void> {
    await this.edit(row.path, `delete ${row.what || "entry"}`, (t) => changeEntry(t, row, null));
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

  /** The bank's figure for an account: any difference becomes an Adjustment entry. Returns the difference. */
  async check(a: Account, actual: number, today = todayISO()): Promise<number> {
    const now = balance(a, this.data().rows, today);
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
    const f = this.file(path);
    if (!f) throw new Error(`There's no note at ${path}.`);
    const before = await this.app.vault.read(f);
    await this.app.fileManager.processFrontMatter(f, (fm: FM) => merge(fm, next));
    const after = await this.app.vault.read(f);
    this.texts.set(path, after);
    this.memo = null;
    if (label !== null) this.undo.record({ path, before, after, label }, Date.now());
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
    if ([...this.texts.keys()].some((p) => same(p, path)) || this.file(path)) throw new Error(`There's already one called ${clean}.`);
    const hub = this.settings().hub;
    await this.edit(path, `add ${clean}`, () => `---\n${yaml(filled({ up: hub ? `[[${hub}]]` : null, ...fm }))}---\n`);
    this.notify();
    return path;
  }
  /** Renames a note. An account's entries name it in plain text, so they are changed with it. */
  async renameNote(path: string, name: string): Promise<string> {
    const f = this.file(path);
    const clean = safeName(name);
    if (!f || !clean || clean === f.basename) return path;
    const target = normalizePath(`${f.parent?.path ?? this.folder}/${clean}.md`);
    const old = f.basename;
    if (!same(target, path) && [...this.texts.keys()].some((p) => same(p, target))) throw new Error(`There's already one called ${clean}.`);
    const isAccount = path.startsWith(`${this.folder}/${SUB.accounts}/`);
    const label = `rename ${old}`;
    const text = await this.app.vault.read(f);
    await this.app.fileManager.renameFile(f, target);
    this.texts.delete(path);
    this.texts.set(target, await this.app.vault.read(f));
    this.memo = null;
    this.undo.record({ path: target, fromPath: path, before: text, after: this.texts.get(target)!, label }, Date.now());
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
  async trashNote(path: string): Promise<void> {
    const f = this.file(path);
    if (f) await this.app.fileManager.trashFile(f);
    this.fileGone(path);
  }

  async saveBudget(cats: Category[], label = "edit the budget"): Promise<void> {
    await this.edit(this.budgetPath, label, (t) => writeBudget(t, cats), this.pageText("Budget", "What each category may take a month: yours, and the joint account's."));
    this.notify();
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
    if (this.posting || !this.ready || !this.settings().postBills) return 0;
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
    for (const e of [...step.entries].reverse()) {
      const f = this.file(e.path);
      const act = undoAction(e, f ? await this.app.vault.read(f) : null);
      if (act.kind === "skip" || !f) {
        skipped.push(`${e.path.split("/").pop()!.replace(/\.md$/, "")} (${act.kind === "skip" ? act.why : "it's gone"})`);
        continue;
      }
      done++;
      this.texts.delete(e.path);
      if (act.kind === "trash") {
        await this.app.fileManager.trashFile(f);
        continue;
      }
      if (act.renameTo && !this.app.vault.getAbstractFileByPath(act.renameTo)) await this.app.fileManager.renameFile(f, act.renameTo);
      await this.app.vault.modify(f, act.text);
      this.texts.set(f.path, act.text);
    }
    this.notify();
    return { label: step.entries[0].label, done, skipped };
  }
}
