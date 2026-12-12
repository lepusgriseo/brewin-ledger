import { MarkdownRenderChild, Notice, Plugin, WorkspaceLeaf } from "obsidian";
import { SearchModal } from "./searchModal";
import { WeeklyModal } from "./weeklyModal";
import { CsvModal } from "./csvModal";
import { ReportsModal } from "./reportsModal";
import { PayslipModal } from "./payslipModal";
import { LotPicker, MetalLotModal } from "./metalModal";
import { SpotPrices } from "./spot";
import { SaleModal } from "./metalSaleModal";
import { ExportModal } from "./exportModal";
import { ReconcileModal } from "./reconcileModal";
import { TestBackupModal } from "./testModals";
import { LEDGER_VIEW, LedgerView, TABS, Tab } from "./view";
import { LedgerSettingTab, LedgerSettings, cleanSettings } from "./settings";
import { LedgerStore } from "./store";
import { EntryModal, Prefill } from "./entryModal";
import { SettleModal } from "./settleModal";
import { AccountModal, PlannedModal, PotModal } from "./recordModals";
import { renderBlock } from "./block";
import { LockWatch } from "./lock";
import { LockedAddModal, UnlockModal } from "./lockModals";
import { closeWindows } from "./ui";
import { monthSummary, rangeTotals, toSettle } from "./ledger";
import { billsToCome } from "./forecast";
import { Category } from "./table";
import { toPence } from "./money";
import { addMonths, monthOf, todayISO } from "./dates";

const STARTER: [string, Category["kind"], string[]][] = [
  ["Food", "spending", ["Groceries", "Eating out"]],
  ["Home", "spending", ["Rent", "Energy"]],
  ["Transport", "spending", []],
  ["Subscriptions", "spending", []],
  ["Personal", "spending", []],
  ["Other", "spending", []],
  ["Income", "income", ["Salary", "Interest"]],
];

interface HabitsApi {
  day?: (iso: string) => { path: string; title: string; value: number }[];
  checkIn?: (path: string) => Promise<void>;
}

export default class BrewinLedgerPlugin extends Plugin {
  settings!: LedgerSettings;
  store!: LedgerStore;
  spot!: SpotPrices;
  private watch = new LockWatch(this);

  /**
   * Read-only, for notes and other plugins: `app.plugins.plugins["brewin-ledger"].api`. Amounts are
   * in pence. A note that saves what this returns is saving your figures, so think where it's kept.
   */
  readonly api = {
    version: 2,
    /** Encrypted, and waiting for the password: `range` and `month` give null until it's unlocked. */
    locked: (): boolean => !this.store.isOpen,
    /** Income, spending and days logged, both dates included. */
    range: (from: string, to: string): { income: number; spent: number; daysLogged: number; days: number } | null => {
      if (!this.store.isOpen) return null;
      const d = this.store.data();
      return rangeTotals(from, to, d.rows, d.ix, d.cats);
    },
    /** This month: spent, budget, what's left after bills to come, and what the joint account owes you. */
    month: (): { spent: number; budget: number | null; left: number | null; jointOwes: number } | null => {
      if (!this.store.isOpen) return null;
      const d = this.store.data();
      const today = todayISO();
      const s = monthSummary(monthOf(today), "mine", d.rows, d.ix, this.store.catsAt(monthOf(today)));
      return { spent: s.spent, budget: s.budget, left: s.budget === null ? null : s.budget - s.spent - billsToCome(d.bills, d.ix, today), jointOwes: toSettle(d.rows, d.ix).total };
    },
    open: (tab?: Tab): Promise<void> => this.openView(tab),
    add: (): void => this.quickAdd(),
  };

  onunload(): void {
    closeWindows();
    this.store.lock();
  }
  async onload(): Promise<void> {
    this.settings = cleanSettings(await this.loadData());
    this.store = new LedgerStore(this.app, () => this.settings);
    this.spot = new SpotPrices(this.app, () => this.settings, () => this.redraw());
    this.store.spot = () => (this.spot.on ? this.spot.spot() : {});
    this.store.onLogged = (date) => void this.tickHabit(date);
    this.registerView(LEDGER_VIEW, (leaf: WorkspaceLeaf) => new LedgerView(leaf, this));
    this.addRibbonIcon("wallet", "Ledger", () => void this.openView());
    this.addCommand({ id: "open", name: "Open the Ledger", callback: () => void this.openView() });
    this.addCommand({ id: "add", name: "Add an entry", callback: () => this.quickAdd() });
    this.addCommand({ id: "new-account", name: "Add an account", callback: () => this.unlocked(() => new AccountModal(this.app, this, null).open()) });
    this.addCommand({ id: "new-pot", name: "Add a pot to an account", callback: () => this.unlocked(() => new PotModal(this.app, this).open()) });
    this.addCommand({ id: "move", name: "Move money between accounts", callback: () => this.quickAdd({ move: true }) });
    this.addCommand({ id: "settle", name: "Settle up with the joint account", callback: () => this.unlocked(() => new SettleModal(this.app, this).open()) });
    this.addCommand({ id: "nothing-spent", name: "Nothing spent today", callback: () => this.unlocked(() => void this.nothingSpent()) });
    this.addCommand({ id: "test-backup", name: "Test the latest backup", callback: () => this.unlocked(() => new TestBackupModal(this.app, this).open()) });
    this.addCommand({ id: "reconcile", name: "Check an account against a statement", callback: () => this.unlocked(() => new ReconcileModal(this.app, this).open()) });
    this.addCommand({ id: "export", name: "Export entries and receipts", callback: () => this.unlocked(() => new ExportModal(this.app, this).open()) });
    this.addCommand({ id: "payslip", name: "Add a payslip", checkCallback: (checking) => {
      if (!this.settings.payslipsOn) return false;
      if (!checking) this.unlocked(() => new PayslipModal(this.app, this).open());
      return true;
    } });
    this.addCommand({ id: "metal-purchase", name: "Add a metal purchase", callback: () => this.unlocked(() => new MetalLotModal(this.app, this, null).open()) });
    this.addCommand({ id: "metal-sale", name: "Record a metal sale", callback: () => this.unlocked(() => new SaleModal(this.app, this).open()) });
    this.addCommand({ id: "metal-purchase-change", name: "Change a metal purchase", callback: () => this.unlocked(() => new LotPicker(this.app, this).open()) });
    this.addCommand({ id: "reports", name: "Reports", callback: () => this.unlocked(() => new ReportsModal(this.app, this).open()) });
    this.addCommand({ id: "bank-file", name: "Check against the bank's file", callback: () => this.unlocked(() => new CsvModal(this.app, this).open()) });
    this.addCommand({ id: "weekly", name: "Weekly money check", callback: () => this.unlocked(() => new WeeklyModal(this.app, this).open()) });
    this.addCommand({ id: "search", name: "Search entries", callback: () => this.unlocked(() => new SearchModal(this.app, this).open()) });
    this.addCommand({ id: "plan", name: "Plan a cost", callback: () => this.unlocked(() => new PlannedModal(this.app, this, null, addMonths(monthOf(todayISO()), 1)).open()) });
    this.addCommand({
      id: "lock",
      name: "Lock the Ledger",
      checkCallback: (checking) => {
        if (this.store.mode !== "open") return false;
        if (!checking) this.lock();
        return true;
      },
    });
    this.addCommand({
      id: "undo",
      name: "Undo the last change",
      checkCallback: (checking) => {
        if (!this.store.undoLabel()) return false;
        if (!checking) void this.undo();
        return true;
      },
    });
    // obsidian://brewin-ledger opens quick add; ?tab=bills opens a tab, ?amount=4.50&what=Coffee fills it in.
    this.registerObsidianProtocolHandler("brewin-ledger", (p) => {
      const tab = TABS.find(([t]) => t === p.tab)?.[0];
      this.app.workspace.onLayoutReady(() => {
        if (tab) return void this.openView(tab);
        void this.whenReady().then(() => this.quickAdd({ amount: Math.abs(toPence(p.amount ?? "") ?? 0) || undefined, what: p.what, move: !!p.move }));
      });
    });
    this.registerMarkdownCodeBlockProcessor("brewin-ledger", (src, el, ctx) => {
      const child = new MarkdownRenderChild(el);
      ctx.addChild(child);
      const draw = () => renderBlock(el, this, src);
      draw();
      child.register(this.store.onChange(draw));
    });
    this.addSettingTab(new LedgerSettingTab(this.app, this));

    this.app.workspace.onLayoutReady(() => {
      // Listened for only now: before this, Obsidian reports every file in the vault as new.
      this.registerEvent(this.app.vault.on("create", (f) => void this.store.fileChanged(f)));
      this.registerEvent(this.app.vault.on("modify", (f) => void this.store.fileChanged(f)));
      this.registerEvent(this.app.vault.on("delete", (f) => this.store.fileGone(f.path)));
      this.registerEvent(this.app.vault.on("rename", (f, old) => {
        this.store.fileGone(old);
        void this.store.fileChanged(f);
      }));
      void this.store.load();
      this.watch.start();
      // A little later, so what another device posted has had a chance to sync in; then hourly.
      this.registerInterval(window.setInterval(() => void this.postDue(), 3600000));
      const first = window.setTimeout(() => void this.postDue(), 20000);
      this.register(() => window.clearTimeout(first));
    });
  }

  private async whenReady(): Promise<void> {
    if (!this.store.ready) await this.store.load();
  }
  async postDue(): Promise<void> {
    try {
      const n = await this.store.postDue();
      if (n) new Notice(`Ledger: ${n} bill${n === 1 ? "" : "s"} or payment${n === 1 ? "" : "s"} posted.`);
    } catch (e) {
      console.error("Brewin Ledger: couldn't post what's due", e);
      new Notice(`Ledger couldn't post what's due: ${(e as Error).message}`);
    }
  }
  private habitsApi(): HabitsApi | null {
    const plugins = (this.app as unknown as { plugins?: { plugins?: Record<string, { api?: HabitsApi }> } }).plugins?.plugins;
    const api = plugins?.["brewin-habits"]?.api;
    return api?.day && api.checkIn ? api : null;
  }
  /** The habits Brewin Habits has today, by name. */
  habitNames(): string[] {
    try {
      return this.habitsApi()?.day!(todayISO()).map((r) => r.title) ?? [];
    } catch {
      return [];
    }
  }
  /** Ticks the chosen habit for today, if it isn't already. Only ever yes: no amount is passed on. */
  async tickHabit(date: string): Promise<void> {
    const name = this.settings.habit.trim().toLowerCase();
    const api = this.habitsApi();
    if (!name || !api || date !== todayISO()) return;
    try {
      const row = api.day!(date).find((r) => r.title.trim().toLowerCase() === name);
      if (row && !(row.value > 0)) await api.checkIn!(row.path);
    } catch (e) {
      console.error("Brewin Ledger: couldn't tick the habit", e);
    }
  }
  async nothingSpent(): Promise<void> {
    try {
      await this.store.nothingSpent();
      new Notice("Nothing spent today: logged.");
    } catch (e) {
      new Notice((e as Error).message);
    }
  }
  quickAdd(pre: Prefill = {}): void {
    // Locked, this asks only for what can be saved without showing anything.
    if (this.store.mode === "locked") return new LockedAddModal(this.app, this, pre).open();
    if (!this.store.isOpen) return void this.openView();
    new EntryModal(this.app, this, null, pre).open();
  }
  /** Does this now, or once the Ledger has been unlocked. */
  unlocked(act: () => void): void {
    if (this.store.isOpen) act();
    else if (this.store.mode === "locked") new UnlockModal(this.app, this, act).open();
    else void this.openView();
  }
  /** Forgets the key and the figures, and closes anything showing them. */
  lock(): void {
    if (this.store.mode !== "open") return;
    closeWindows();
    this.store.lock();
  }
  /** After unlocking: what fell due while it was locked. */
  async opened(): Promise<void> {
    this.watch.touch();
    await this.postDue();
  }
  async startLedger(): Promise<void> {
    await this.store.saveBudget(STARTER.map(([name, kind, subs]) => ({ name, kind, subs, mine: null, joint: null })), "start the ledger");
    await this.openView("worth");
  }

  async undo(): Promise<void> {
    const r = await this.store.undoLast();
    if (!r) return void new Notice("Nothing to undo.");
    if (!r.done) new Notice(`Couldn't undo ${r.label}: ${r.skipped.join(", ")}.`);
    else new Notice(r.skipped.length ? `Undid ${r.label}, but left ${r.skipped.join(", ")}.` : `Undid ${r.label}.`);
  }
  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.store.notify();
  }
  /** Draws the open Ledger views again, for a change that isn't in the notes (prices, settings). */
  redraw(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(LEDGER_VIEW)) if (leaf.view instanceof LedgerView) leaf.view.redraw();
  }
  async openView(tab?: Tab): Promise<void> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(LEDGER_VIEW)[0];
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      await leaf.setViewState({ type: LEDGER_VIEW, active: true });
    }
    await workspace.revealLeaf(leaf);
    if (tab && leaf.view instanceof LedgerView) leaf.view.show(tab);
  }
}
