// The Ledger: Month (what's left, where it went, every entry), Bills, Worth (accounts and goals) and
// Ahead (the next twelve months).

import { ItemView, Menu, Notice, TFile, WorkspaceLeaf, debounce, setIcon } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { Account, CategoryLine, GROUPS, byBank, kindRuns, NO_BANK, OWNER_LABEL, PERSON, Side, balance, isNoSpend, loggedOn, canSplit, effect, findAccount, incomeNames, isSetUp, monthSummary, netWorth, potsOf, toSettle, whole, worthOverTime } from "./ledger";
import { Bill, BillKind, CHECK_NOTE, due, everyLabel, monthly, nextDate, posting, priceChange, repeatOf, upcoming, yearly } from "./bills";
import { billFm } from "./records";
import { averageMonths, billsToCome, lookAhead } from "./forecast";
import { Goal, goalProgress, monthlySpending, sortGoals, targetOf } from "./goals";
import { Row, mainOf, same, subOf } from "./table";
import { Data } from "./store";
import { BANK_COLOURS, BankColour, colourOf } from "./bankColours";
import { money, pounds } from "./money";
import { addDays, addMonths, dayLabel, daysBetween, isMonth, monthEnd, monthName, monthOf, monthShort, niceDate, todayISO, weekStart } from "./dates";
import { lineChart, stackBar, stepChart } from "./charts";
import { MoreItem, addBtn, iconBtn, moreBtn, viewBar } from "./bar";
import { C, button, chip, iconButton, meter, potLabel, segments, tappable } from "./ui";
import { EntryModal } from "./entryModal";
import { SettleModal } from "./settleModal";
import { FixModal, drawLocked } from "./lockModals";
import { LooseModal } from "./receiptUi";
import { SearchModal } from "./searchModal";
import { ReportsModal } from "./reportsModal";
import { WeeklyModal } from "./weeklyModal";
import { ReconcileModal } from "./reconcileModal";
import { ExportModal } from "./exportModal";
import { weeklyDue } from "./weekly";
import { splitBase } from "./split";
import { TagTotal, tagTotals } from "./tags";
import { TagBudgetModal } from "./tagModal";
import { headingOver } from "./pace";
import { byPot, setAsides } from "./setaside";
import { readRule, split } from "./needs";
import { coverFrom, potsCover, shortfalls } from "./shortfall";
import { creditRunningOut, creditState, creditStates, isCredit, topUpFrom } from "./credit";
import { cardPayments } from "./card";
import { renewalsDue } from "./renewals";
import { findRepeats } from "./repeats";
import { savingsAhead } from "./interest";
import { worthSplit } from "./invest";
import { isaKind, isaPaidIn, overLimits } from "./isa";
import { perLicence } from "./protection";
import { inventoryItems, ownedValue } from "./owned";
import { MonthBudgetModal } from "./monthBudgetModal";
import { isToSort, placeMove } from "./sealed";
import { holdingGroups, metalTotals, SORTS, SortKey, Spot } from "./metalHoldings";
import { Form, Metal } from "./metals";
import { SPOT_CURRENCY, SpotQuote, ageWords, isCurrent } from "./prices";
import { MetalLotModal } from "./metalModal";
import { SaleModal } from "./metalSaleModal";
import { salesOf, taxYearGains } from "./metalSales";
import { CgtFilter, LotFilter, NO_FILTER, NO_PLACE, allocation, costSteps, filterChoices, isFiltered, matchesFilter, recentActivity, storageSummary, validFilter } from "./metalBreakdown";
import { AccountModal, BillModal, BudgetModal, GoalModal, PlannedModal, PotModal, SetupModal } from "./recordModals";

export const LEDGER_VIEW = "brewin-ledger-view";
/** Per device: how Worth puts accounts together, "bank" (the default) or "kind". */
const ACCOUNTS_BY = "brewin-ledger-accounts-by";
export type Tab = "month" | "bills" | "worth" | "ahead" | "metals";
export const TABS: [Tab, string][] = [["month", "Month"], ["bills", "Bills"], ["worth", "Worth"], ["ahead", "Ahead"], ["metals", "Metals"]];
/** How the Metals tab sorts its products, on this device. */
const METALS_SORT = "brewin-ledger-metals-sort";

export class LedgerView extends ItemView {
  private tab: Tab = "month";
  private month = monthOf(todayISO());
  private side: Side = "mine";
  private only: string | null = null;
  private extra = 0;
  private showAll = false;
  private unsub: (() => void) | null = null;
  private drawnOn = "";
  private width = 0;
  private refresh = debounce(() => this.render(), 80, true);

  constructor(leaf: WorkspaceLeaf, private plugin: BrewinLedgerPlugin) {
    super(leaf);
  }
  getViewType(): string {
    return LEDGER_VIEW;
  }
  getDisplayText(): string {
    return "Ledger";
  }
  getIcon(): string {
    return "wallet";
  }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("brewin-ledger");
    this.unsub = this.plugin.store.onChange(() => this.refresh());
    // Left open overnight, "today" and the bills due move on.
    this.registerInterval(window.setInterval(() => {
      if (this.drawnOn && this.drawnOn !== todayISO()) {
        if (this.month === monthOf(this.drawnOn)) this.month = monthOf(todayISO());
        this.render();
      }
    }, 60000));
    this.render();
  }
  async onClose(): Promise<void> {
    this.unsub?.();
  }
  onResize(): void {
    const w = Math.round(this.contentEl.clientWidth);
    if (w && Math.abs(w - this.width) > 20) this.refresh();
  }
  redraw(): void {
    this.refresh();
  }
  show(tab: Tab): void {
    this.tab = tab;
    this.render();
    this.contentEl.scrollTop = 0;
  }

  private cur = (p: number): string => money(p, this.plugin.settings.currency);
  private short = (p: number): string => pounds(p, this.plugin.settings.currency);

  render(): void {
    const root = this.contentEl;
    const scroll = root.scrollTop;
    this.width = Math.round(root.clientWidth);
    this.drawnOn = todayISO();
    root.empty();
    const { store } = this.plugin;
    if (store.ready && !store.isOpen) {
      this.only = null;
      drawLocked(root.createDiv({ cls: C("empty") }), this.plugin, true);
      return;
    }
    const bar = viewBar(root, "Ledger");
    const going = store.isOpen && store.started;
    if (going) iconBtn(bar, "search", "Search entries", () => new SearchModal(this.app, this.plugin).open());
    if (store.mode === "open") iconBtn(bar, "lock", "Lock the Ledger", () => this.plugin.lock());
    if (going) moreBtn(bar, "More", () => this.moreItems());
    addBtn(bar, "Add to the ledger", () => this.plugin.quickAdd());
    if (!store.ready) {
      root.createDiv({ cls: C("muted"), text: "Reading the notes…" });
      return;
    }
    if (!store.started) return this.drawStart(root);

    const d = store.data();
    // The Metals tab only for someone who holds metal: one tab fewer for everyone else.
    const metals = d.lots.length > 0 || d.accounts.some((a) => a.metals);
    if (this.tab === "metals" && !metals) this.tab = "worth";
    const tabs = root.createDiv({ cls: C("tabs") });
    tabs.setAttr("role", "tablist");
    for (const [t, label] of TABS) {
      if (t === "metals" && !metals) continue;
      const b = tabs.createEl("button", { cls: [C("tab"), ...(this.tab === t ? ["is-active"] : [])], text: label });
      b.setAttr("role", "tab");
      b.setAttr("aria-selected", this.tab === t ? "true" : "false");
      b.addEventListener("click", () => this.show(t));
    }
    const body = root.createDiv({ cls: C("body") });
    this.drawAttention(body, d);
    if (this.tab === "month") this.drawMonth(body, d);
    else if (this.tab === "bills") this.drawBills(body, d);
    else if (this.tab === "worth") this.drawWorth(body, d);
    else if (this.tab === "metals") this.drawMetals(body, d);
    else this.drawAhead(body, d);
    root.scrollTop = scroll;
  }

  /** What isn't done every day, behind the bar's ⋯. */
  private moreItems(): MoreItem[] {
    const { app, plugin } = this;
    const undo = plugin.store.undoLabel();
    const open = plugin.store.data().accounts.filter((a) => !a.closed);
    return [
      ...(undo ? [{ title: `Undo ${undo}`, icon: "undo-2", run: () => void plugin.undo() }] : []),
      ...(open.length > 1 ? [{ title: "Move money", icon: "arrow-right-left", run: () => plugin.quickAdd({ move: true }) }] : []),
      { title: "Reports", icon: "bar-chart-3", run: () => new ReportsModal(app, plugin).open() },
      { title: "Weekly money check", icon: "calendar-check", run: () => new WeeklyModal(app, plugin).open() },
      ...(open.length ? [{ title: "Check against a statement", icon: "list-checks", run: () => new ReconcileModal(app, plugin).open() }] : []),
      { title: "Budget and categories", icon: "sliders-horizontal", run: () => new BudgetModal(app, plugin).open() },
      { title: "Export", icon: "download", run: () => new ExportModal(app, plugin).open() },
    ];
  }

  private drawStart(root: HTMLElement): void {
    const c = root.createDiv({ cls: C("empty") });
    c.createDiv({ cls: C("card-title"), text: "Start your ledger" });
    c.createDiv({ text: `This makes a Budget note with a few categories in "${this.plugin.store.folder}". Then you add your accounts and what they hold today.` });
    button(c, "Start", { cta: true, on: () => void this.plugin.startLedger() });
  }

  // ── What needs a look ─────────────────────────────────────────────────────

  private drawAttention(body: HTMLElement, d: Data): void {
    const today = todayISO();
    const box = createDiv({ cls: [C("card"), C("attention")] });
    // Money running short or due comes first, whatever else is waiting.
    const soon: HTMLElement[] = [];
    const line = (text: string, act: string, on: () => void, urgent = false) => {
      const r = box.createDiv({ cls: C("row") });
      if (urgent) soon.push(r);
      r.createDiv({ cls: C("grow"), text });
      button(r, act, { on });
    };
    const waiting = d.accounts.filter((a) => !isSetUp(a) && !a.closed).length;
    if (!waiting && weeklyDue(this.plugin.settings.weeklyDone, today)) line("Time for the weekly money check: about two minutes.", "Start", () => new WeeklyModal(this.app, this.plugin).open());
    if (waiting) line(`${waiting} account${waiting === 1 ? " needs" : "s need"} a balance.`, "Set up", () => new SetupModal(this.app, this.plugin).open());
    const drafts = d.bills.filter((b) => !b.active && !b.lastPosted).length;
    if (drafts && this.tab !== "bills") line(`${drafts} bill${drafts === 1 ? "" : "s"} to confirm.`, "Look", () => this.show("bills"));
    const check = d.rows.filter((r) => r.note === CHECK_NOTE);
    for (const r of check.slice(0, 3)) line(`Check ${r.what}: ${this.cur(Math.abs(r.amount))}, ${niceDate(r.date)}.`, "Check", () => new EntryModal(this.app, this.plugin, r).open());
    const sort = d.rows.filter((r) => isToSort(r.note));
    for (const r of sort.slice(0, 5)) line(`Sort ${r.what}: ${this.cur(Math.abs(r.amount))}, ${niceDate(r.date)}.`, "Sort", () => new EntryModal(this.app, this.plugin, r).open());
    if (sort.length > 5) box.createDiv({ cls: C("muted"), text: `and ${sort.length - 5} more to sort` });
    for (const m of d.moves) {
      const at = placeMove(m, d.accounts);
      line(`Moved ${this.cur(Math.abs(m.amount))}, ${niceDate(m.date)}: which accounts?`, "Finish", () => new EntryModal(this.app, this.plugin, null, {
        move: true, amount: Math.abs(m.amount), what: m.what, date: m.date, waiting: m.id, receipts: m.receipts, account: at.from ?? undefined, to: at.to ?? undefined,
        note: [m.note, at.from && at.to ? "" : `typed as ${m.move!.from || "?"} → ${m.move!.to || "?"}`].filter(Boolean).join(" · "),
      }).open());
    }
    if (d.waiting) line(`${d.waiting} ${d.waiting === 1 ? "entry" : "entries"} added while locked ${d.waiting === 1 ? "has" : "have"} no account to go to, or couldn't be opened.`, "Accounts", () => this.show("worth"));
    if (d.loose.length) line(`${d.loose.length} receipt${d.loose.length === 1 ? " has" : "s have"} no entry.`, "Look", () => new LooseModal(this.app, this.plugin, d.loose).open());
    if (check.length > 3) box.createDiv({ cls: C("muted"), text: `and ${check.length - 3} more amounts to check` });
    if (!this.plugin.settings.postBills) {
      const late = d.bills.filter((b) => due(b, today).length).length;
      if (late) line(`${late} bill${late === 1 ? " is" : "s are"} due, and posting is off in settings.`, "Look", () => this.show("bills"));
    }
    for (const p of d.planned.filter((x) => !x.done && (isMonth(x.when) ? monthEnd(x.when) : x.when) < today).slice(0, 3)) {
      line(`Was ${p.what} (${this.cur(p.amount)}) paid?`, "Answer", () => new PlannedModal(this.app, this.plugin, p).open());
    }
    for (const r of renewalsDue(d.bills, today)) {
      const when = r.days > 0 ? `in ${r.days} day${r.days === 1 ? "" : "s"}, ${niceDate(r.date, today)}` : r.days === 0 ? "today" : `on ${niceDate(r.date, today)}`;
      const words = r.trial
        ? r.days >= 0 ? `${r.bill.name}: the free trial ends ${when}. Cancel it, or it starts charging.` : `${r.bill.name}: the free trial ended ${when}. Kept it? Clear the date; cancelled? Stop the bill.`
        : r.days >= 0 ? `${r.bill.name}: the contract ends ${when}. Check the price before it renews.` : `${r.bill.name}: the contract ended ${when}. Put in the new price and end date.`;
      line(words, "Look", () => new BillModal(this.app, this.plugin, r.bill).open());
    }
    const cardsDue = cardPayments(d.accounts, d.rows, today);
    for (const c of cardsDue.filter((x) => !x.estimate && x.date <= addDays(today, 7))) {
      line(`Pay ${c.card.name}: ${this.cur(c.amount)} by ${niceDate(c.date, today)}.`, "Pay", () => new EntryModal(this.app, this.plugin, null, { move: true, account: c.from ?? undefined, to: c.card.name, amount: c.amount, what: "Card payment" }).open(), true);
    }
    for (const sf of this.plugin.settings.shortfallOn ? shortfalls(d.accounts, d.rows, d.bills, today, 35, cardsDue) : []) {
      const cover = potsCover(sf, d.accounts) ? ` Its pots hold ${this.cur(sf.inPots)}.` : "";
      const when = sf.payDay ? `, before pay on ${niceDate(sf.payDay, today)}` : "";
      line(`${sf.account.name} may run short: about ${this.cur(sf.low)} by ${niceDate(sf.on, today)}${when}, with bills still to come and about ${this.cur(sf.perDay)} a day of usual spending.${cover}`, "Move money", () =>
        new EntryModal(this.app, this.plugin, null, { move: true, to: sf.account.name, account: coverFrom(sf, d.accounts, d.rows, today)?.name, amount: Math.ceil(-sf.low / 1000) * 1000 }).open(), true);
    }
    for (const s of this.plugin.settings.shortfallOn ? creditRunningOut(creditStates(d.accounts, d.rows, d.bills, today), today) : []) {
      const f = s.firstShort!;
      const when = f.date < today ? `was due ${niceDate(f.date, today)}` : f.date === today ? "is due today" : `is due ${niceDate(f.date, today)}`;
      line(`${s.account.name}: ${this.cur(s.now)} of credit won't cover ${f.bill.name} (${this.cur(-f.change)}), which ${when}. Top up ${this.cur(f.short)}.`, "Top up", () =>
        new EntryModal(this.app, this.plugin, null, { move: true, to: s.account.name, account: topUpFrom(s.account, d.accounts, d.rows, today)?.name, amount: f.short, what: "Top up" }).open(), true);
    }
    if (d.extra.length) line(`${d.extra.length} posting${d.extra.length === 1 ? " was" : "s were"} made on two devices. Counted once.`, "Tidy", () => void this.plugin.store.tidy());
    if (d.problems.length) {
      const det = box.createEl("details");
      det.createEl("summary", { text: `${d.problems.length} thing${d.problems.length === 1 ? "" : "s"} couldn't be read` });
      for (const p of d.problems.slice(0, 20)) {
        const r = det.createDiv({ cls: C("row") });
        const t = r.createDiv({ cls: C("grow") });
        t.createDiv({ text: `${p.path.split("/").pop()!.replace(/\.md$/, "")}: ${p.why}` });
        if (p.raw) t.createDiv({ cls: [C("muted"), C("raw")], text: p.raw });
        if (this.plugin.store.mode === "plain") button(r, "Open", { on: () => void this.openNote(p.path, p.line) });
        else if (this.plugin.store.textOf(p.path)) button(r, "Fix", { on: () => new FixModal(this.app, this.plugin, p).open() });
      }
    }
    // Three at a time: the rest wait behind a line, so the month itself stays in view.
    box.prepend(...soon);
    const lines = Array.from(box.children);
    if (lines.length > 4) {
      const more = box.createEl("details");
      more.createEl("summary", { text: `${lines.length - 3} more to look at` });
      more.append(...lines.slice(3));
    }
    if (lines.length) body.appendChild(box);
  }
  private async openNote(path: string, line = 0): Promise<void> {
    const f = this.app.vault.getAbstractFileByPath(path);
    if (f instanceof TFile) await this.app.workspace.getLeaf("tab").openFile(f, { eState: { line } });
  }

  // ── Month ─────────────────────────────────────────────────────────────────

  private drawMonth(body: HTMLElement, d: Data): void {
    const today = todayISO();
    const now = monthOf(today);
    const isNow = this.month === now;
    const hasJoint = d.accounts.some((a) => a.owner === "joint");
    if (!hasJoint) this.side = "mine";
    const nav = body.createDiv({ cls: C("nav") });
    const go = (n: number) => {
      this.month = addMonths(this.month, n);
      this.only = null;
      this.showAll = false;
      this.render();
    };
    iconButton(nav, "chevron-left", "Month before", () => go(-1));
    nav.createDiv({ cls: C("nav-title"), text: monthName(this.month) });
    iconButton(nav, "chevron-right", "Month after", () => go(1)).disabled = this.month >= addMonths(now, 1);
    if (hasJoint) segments<Side>(nav, "Whose", [["mine", "Mine"], ["joint", "Joint"]], this.side, (s) => {
      this.side = s;
      this.only = null;
      this.render();
    });

    const s = monthSummary(this.month, this.side, d.rows, d.ix, this.plugin.store.catsAt(this.month));
    const cols = body.createDiv({ cls: C("cols") });
    const left = cols.createDiv();
    const hero = left.createDiv({ cls: [C("card"), C("hero")] });
    if (s.budget !== null) {
      const coming = isNow ? billsToCome(d.bills, d.ix, today, this.side) : 0;
      const rest = s.budget - s.spent - coming;
      const days = daysBetween(today, monthEnd(now)) + 1;
      hero.createDiv({ cls: C("muted"), text: isNow ? (rest < 0 ? "Over budget by" : "Left to spend") : rest < 0 ? "Went over budget by" : "Under budget by" });
      hero.createDiv({ cls: [C("hero-figure"), ...(rest < 0 ? ["is-over"] : [])], text: this.cur(Math.abs(rest)) });
      meter(hero, ((s.spent + coming) / Math.max(1, s.budget)) * 100, "Budget used", rest < 0 ? "over" : "ok");
      const bits = [`${this.cur(s.spent)} of ${this.cur(s.budget)} spent`];
      if (coming) bits.push(`${this.cur(coming)} kept for bills to come`);
      if (isNow && rest > 0) bits.push(`${this.cur(Math.floor(rest / days))} a day until ${niceDate(monthEnd(now))}`);
      hero.createDiv({ cls: C("muted"), text: bits.join(" · ") });
    } else {
      hero.createDiv({ cls: C("muted"), text: isNow ? "Spent so far" : "Spent" });
      hero.createDiv({ cls: C("hero-figure"), text: this.cur(s.spent) });
      const r = hero.createDiv({ cls: C("row") });
      r.createDiv({ cls: [C("muted"), C("grow")], text: "Set a budget to see what's left to spend." });
      button(r, "Set a budget", { on: () => new BudgetModal(this.app, this.plugin).open() });
    }

    const tiles = left.createDiv({ cls: C("tiles") });
    const tile = (label: string, v: string, sub = "") => {
      const t = tiles.createDiv({ cls: C("tile") });
      t.createDiv({ cls: C("muted"), text: label });
      t.createDiv({ cls: C("tile-figure"), text: v });
      if (sub) t.createDiv({ cls: C("muted"), text: sub });
      return t;
    };
    tile(this.side === "mine" ? "Came in" : "Paid in", this.cur(s.income), s.incomeBy.length > 1 ? s.incomeBy.map((i) => `${i.name} ${this.short(i.amount)}`).join(", ") : "");
    tile("Went out", this.cur(s.spent));
    if (s.adjusted) tile("Unexplained", this.cur(s.adjusted), "from balance checks");
    const owed = toSettle(d.rows, d.ix);
    if (hasJoint && owed.rows.length) {
      const t = tile("Joint owes you", this.cur(owed.total), `${owed.rows.length} purchase${owed.rows.length === 1 ? "" : "s"}`);
      button(t, "Settle up", { on: () => new SettleModal(this.app, this.plugin).open() });
    }

    const cats = left.createDiv({ cls: C("card") });
    const ch = cats.createDiv({ cls: C("card-head") });
    ch.createDiv({ cls: C("card-title"), text: "Where it went" });
    moreBtn(ch, "Budgets", () => [
      { title: "Budget and categories", icon: "sliders-horizontal", run: () => new BudgetModal(this.app, this.plugin).open() },
      { title: `Budget for ${monthName(this.month)} only`, icon: "calendar-range", run: () => new MonthBudgetModal(this.app, this.plugin, this.month).open() },
    ], C("icon-btn"));
    if (!s.lines.length) cats.createDiv({ cls: C("muted"), text: "Nothing spent yet." });
    const top = Math.max(1, ...s.lines.map((l) => l.spent));
    const pace = this.month === monthOf(today) && this.plugin.settings.paceOn ? headingOver(today, this.side, d.rows, d.ix, this.plugin.store.catsAt(this.month), d.bills) : [];
    for (const l of s.lines) {
      const r = cats.createDiv({ cls: [C("cat"), ...(this.only && same(this.only, l.name) ? ["is-on"] : [])] });
      const over = l.budget !== null && l.spent > l.budget;
      const p = pace.find((x) => same(x.category, l.name));
      const near = l.budget !== null && !over && (l.spent > l.budget * 0.85 || !!p);
      const h = r.createDiv({ cls: C("row") });
      h.createDiv({ cls: C("grow"), text: l.name });
      const words = l.budget === null ? this.cur(l.spent) : `${this.cur(l.spent)} of ${this.short(l.budget)}`;
      h.createDiv({ cls: C("num"), text: words });
      meter(r, l.budget === null ? (l.spent / top) * 100 : l.budget ? (l.spent / l.budget) * 100 : 100, l.name, over ? "over" : near ? "near" : "ok");
      const k = this.plugin.store.carriedAt(this.month).get(l.name.toLowerCase())?.[this.side] ?? 0;
      const carriedWords = k > 0 ? `${this.cur(k)} carried in` : k < 0 ? `${this.cur(-k)} overspent last month taken off` : "";
      const onlyNow = d.other.some((o) => o.only && o.month === this.month && same(o.category, l.name));
      const paceWords = p ? `heading over: about ${this.short(p.projected)} by the month end, over from ${niceDate(p.overOn, today)}` : "";
      const left2 = [l.budget === null ? "no budget" : over ? `${this.cur(l.spent - l.budget)} over` : `${this.cur(l.budget - l.spent)} left`, paceWords, carriedWords, onlyNow ? "this month only" : ""].filter(Boolean).join(" · ");
      r.createDiv({ cls: C("muted"), text: left2 });
      tappable(r, `${l.name}: ${words}, ${left2}. Show its entries`, () => {
        this.only = this.only && same(this.only, l.name) ? null : l.name;
        this.render();
      });
    }

    if (s.income || s.spent) button(left, "Month in review", { icon: "bar-chart-3", cls: C("link"), on: () => new ReportsModal(this.app, this.plugin, "review", null, this.month).open() });
    if (this.plugin.settings.needsOn) this.drawSplit(left, d, s.income, s.lines);
    this.drawTags(left, d);
    this.drawEntries(cols.createDiv(), d, s.daysLogged);
  }

  /** Needs, wants and what's kept, against the shares aimed for (50/30/20 unless changed). */
  private drawSplit(parent: HTMLElement, d: Data, income: number, lines: CategoryLine[]): void {
    if (!lines.some((l) => l.spent > 0) && income <= 0) return;
    const aim = readRule(this.plugin.settings.split) ?? [50, 30, 20];
    // This month: pay that's still to come counts too, so the shares mean something before payday.
    const today = todayISO();
    let toCome = 0;
    if (this.month === monthOf(today)) {
      const inc = incomeNames(d.cats);
      for (const u of upcoming(d.bills.filter((b) => b.kind === "income"), today, monthEnd(this.month))) {
        if (u.date <= today) continue;
        const e = effect({ ...posting(u.bill, u.date), path: "", line: -1, raw: "" }, this.side, d.ix, inc);
        if (e.kind === "income") toCome += e.amount;
      }
    }
    const sp = split(income + toCome, lines, d.needs);
    const card = parent.createDiv({ cls: C("card") });
    const head = card.createDiv({ cls: C("card-head") });
    head.createDiv({ cls: C("card-title"), text: "Needs, wants, kept" });
    button(head, "Sort", { icon: "list-checks", label: "Sort categories into needs and wants", on: () => new BudgetModal(this.app, this.plugin).open() });
    if (!sp.pct) return void card.createDiv({ cls: C("muted"), text: "Nothing has come in this month yet, so there's nothing to set it against." });
    const line = (name: string, amount: number, pct: number, target: number | null, most: boolean) => {
      const r = card.createDiv({ cls: C("cat") });
      const h = r.createDiv({ cls: C("row") });
      h.createDiv({ cls: C("grow"), text: name });
      h.createDiv({ cls: C("num"), text: `${this.cur(amount)} · ${pct}%` });
      const off = target !== null && (most ? pct > target : pct < target);
      meter(r, target === null ? pct : (pct / Math.max(1, target)) * 100, name, off ? "over" : "ok");
      const words = target === null ? "" : most ? (off ? `${pct - target} points over the ${target}% aimed for` : `within the ${target}% aimed for`) : off ? `${target - pct} points short of the ${target}% aimed for` : `at least the ${target}% aimed for`;
      if (words) r.createDiv({ cls: C("muted"), text: words });
      r.setAttr("aria-label", `${name}: ${this.cur(amount)}, ${pct}% of what came in. ${words}`);
    };
    line("Needs", sp.needs, sp.pct.needs, aim[0], true);
    line("Wants", sp.wants, sp.pct.wants, aim[1], true);
    if (sp.unsorted > 0) line(`Not sorted: ${sp.unsortedNames.slice(0, 3).join(", ")}${sp.unsortedNames.length > 3 ? "…" : ""}`, sp.unsorted, sp.pct.unsorted, null, true);
    line(this.month === monthOf(today) ? "Kept so far (savings rate)" : "Kept (savings rate)", sp.kept, sp.pct.kept, aim[2], false);
    card.createDiv({ cls: C("muted"), text: toCome ? `Shares of the ${this.cur(income + toCome)} coming in this month, ${this.cur(toCome)} of it still to come.` : `Shares of the ${this.cur(income)} that came in this month.` });
  }

  /** What each tag adds up to, across categories and months, against its budget. */
  private drawTags(parent: HTMLElement, d: Data): void {
    const all = tagTotals(d.rows, d.ix, incomeNames(d.cats));
    const budgets = d.tagBudgets.filter((b) => !all.some((t) => same(t.tag, b.tag)));
    if (!all.length && !d.tagBudgets.length) return;
    const card = parent.createDiv({ cls: C("card") });
    const head = card.createDiv({ cls: C("card-head") });
    head.createDiv({ cls: C("card-title"), text: "Tags" });
    button(head, "Budgets", { icon: "sliders-horizontal", label: "Budgets for tags", on: () => new TagBudgetModal(this.app, this.plugin).open() });
    const today = todayISO();
    const recent = (t: TagTotal) => t.to >= addDays(today, -183) || d.tagBudgets.some((b) => same(b.tag, t.tag));
    const line = (box: HTMLElement, tag: string, t: TagTotal | null) => {
      const budget = d.tagBudgets.find((b) => same(b.tag, tag))?.budget ?? null;
      const spent = t?.spent ?? 0;
      const r = box.createDiv({ cls: C("cat") });
      const h = r.createDiv({ cls: C("row") });
      h.createDiv({ cls: C("grow"), text: `#${tag}` });
      const words = budget === null ? this.cur(spent) : `${this.cur(spent)} of ${this.short(budget)}`;
      h.createDiv({ cls: C("num"), text: words });
      const over = budget !== null && spent > budget;
      if (budget !== null) meter(r, budget ? (spent / budget) * 100 : 100, `#${tag}`, over ? "over" : spent > budget * 0.85 ? "near" : "ok");
      const bits = t ? [`${t.entries} entr${t.entries === 1 ? "y" : "ies"}`, t.from === t.to ? niceDate(t.from, today) : `${niceDate(t.from, today)} to ${niceDate(t.to, today)}`, ...t.byCategory.slice(0, 3).map((c) => `${c.name} ${this.short(c.spent)}`)] : ["nothing yet"];
      if (budget !== null) bits.unshift(over ? `${this.cur(spent - budget)} over` : `${this.cur(budget - spent)} left`);
      r.createDiv({ cls: C("muted"), text: bits.join(" · ") });
      tappable(r, `#${tag}: ${words}. Show its entries`, () => new SearchModal(this.app, this.plugin, `#${tag}`).open());
    };
    for (const t of all.filter(recent)) line(card, t.tag, t);
    for (const b of budgets) line(card, b.tag, null);
    const old = all.filter((t) => !recent(t));
    if (old.length) {
      const det = card.createEl("details");
      det.createEl("summary", { text: `${old.length} older tag${old.length === 1 ? "" : "s"}` });
      for (const t of old) line(det, t.tag, t);
    }
  }

  private drawEntries(el: HTMLElement, d: Data, daysLogged: number): void {
    const today = todayISO();
    const income = incomeNames(d.cats);
    const touches = (r: Row) => [r.account, r.to].some((n) => n && d.ix.get(n.toLowerCase())?.owner === (this.side === "mine" ? "me" : "joint"));
    const counted = (r: Row) => effect(r, this.side, d.ix, income);
    let rows = d.rows.filter((r) => monthOf(r.date) === this.month && (touches(r) || counted(r).kind !== "none"));
    if (this.only) rows = rows.filter((r) => counted(r).kind === "spending" && same(counted(r).category, this.only!));
    rows.sort((a, b) => b.date.localeCompare(a.date) || b.line - a.line);

    const card = el.createDiv({ cls: C("card") });
    const head = card.createDiv({ cls: C("card-head") });
    head.createDiv({ cls: C("card-title"), text: this.only ?? "Entries" });
    if (this.only) {
      const cat = this.only;
      button(head, "Trend", { icon: "trending-up", label: `${cat} over time`, on: () => new ReportsModal(this.app, this.plugin, "trends", { kind: "category", name: mainOf(cat) }).open() });
    }
    if (this.only) button(head, "Show all", { icon: "x", on: () => {
      this.only = null;
      this.render();
    } });
    else head.createDiv({ cls: C("muted"), text: `logged on ${daysLogged} day${daysLogged === 1 ? "" : "s"}` });
    if (!this.only && this.month === monthOf(today) && !loggedOn(d.rows, today)) {
      const r = card.createDiv({ cls: C("row") });
      r.createDiv({ cls: [C("grow"), C("muted")], text: "Nothing logged today." });
      button(r, "Nothing spent today", { icon: "check", on: () => void this.plugin.nothingSpent() });
    }
    if (!rows.length) {
      card.createDiv({ cls: C("muted"), text: this.only ? "Nothing here." : "Nothing logged this month. Add takes a few seconds." });
      return;
    }
    const spent = (list: Row[]) => list.reduce((s, r) => s + (counted(r).kind === "spending" ? counted(r).amount : 0), 0);
    const LIMIT = 60;
    const shown = this.showAll ? rows : rows.slice(0, LIMIT);
    let week = "";
    let day = "";
    for (const r of shown) {
      const w = weekStart(r.date);
      if (w !== week) {
        week = w;
        const h = card.createDiv({ cls: C("week") });
        h.createSpan({ text: `Week of ${niceDate(w, today)}` });
        h.createSpan({ cls: C("num"), text: `${this.cur(spent(rows.filter((x) => weekStart(x.date) === w)))} spent` });
      }
      if (r.date !== day) {
        day = r.date;
        const h = card.createDiv({ cls: C("day") });
        h.createSpan({ text: dayLabel(day, today) });
        const sum = spent(rows.filter((x) => x.date === day));
        if (sum) h.createSpan({ cls: C("num"), text: this.cur(sum) });
      }
      const e = card.createDiv({ cls: C("entry") });
      const main = e.createDiv({ cls: C("grow") });
      if (isNoSpend(r)) {
        e.addClass(C("is-nospend"));
        main.createDiv({ cls: C("entry-what"), text: "Nothing spent" });
        main.createDiv({ cls: C("muted"), text: "a day logged" });
        tappable(e, `Nothing spent, ${dayLabel(r.date, today)}. Open to delete it`, () => new EntryModal(this.app, this.plugin, r).open());
        continue;
      }
      const name = main.createDiv({ cls: C("entry-what"), text: r.what || (r.to ? "Moved" : "No name") });
      const n = r.receipts?.length ?? 0;
      if (n) setIcon(name.createSpan({ cls: C("clip") }), "paperclip");
      const bits = [r.to ? `${r.account} → ${r.to}` : `${subOf(r.category) || mainOf(r.category) || "No category"} · ${r.account}`];
      if (splitBase(r.id)) bits.push("split");
      if (r.for === "joint") bits.push("for joint, to settle");
      if (r.for === "joint settled") bits.push("for joint, settled");
      if (r.note) bits.push(r.note);
      main.createDiv({ cls: C("muted"), text: bits.join(" · ") });
      // A move isn't a gain or a loss, so it has no sign; money in gets a plus.
      e.createDiv({ cls: [C("num"), ...(r.to ? ["is-move"] : r.amount > 0 ? ["is-in"] : [])], text: r.to ? this.cur(r.amount) : `${r.amount > 0 ? "+" : ""}${this.cur(r.amount)}` });
      tappable(e, `Edit ${r.what || "entry"}, ${this.cur(r.amount)}${n ? `, ${n} receipt${n === 1 ? "" : "s"}` : ""}`, () => new EntryModal(this.app, this.plugin, r).open());
    }
    if (shown.length < rows.length) button(card, `Show ${rows.length - shown.length} more`, { on: () => {
      this.showAll = true;
      this.render();
    } });
  }

  // ── Bills ─────────────────────────────────────────────────────────────────

  /** Spending logged by hand on a steady rhythm: offered as a bill that posts itself. */
  private drawRepeats(body: HTMLElement, d: Data, today: string): void {
    if (!this.plugin.settings.repeatsOn) return;
    const found = findRepeats(d.rows, d.bills, d.notBills, today).slice(0, 5);
    if (!found.length) return;
    const card = body.createDiv({ cls: C("card") });
    card.createDiv({ cls: C("card-title"), text: "Looks like a bill" });
    card.createDiv({ cls: C("muted"), text: "These come round on their own. Made into bills, they post themselves." });
    for (const r of found) {
      const row = card.createDiv({ cls: C("entry") });
      const m = row.createDiv({ cls: C("grow") });
      m.createDiv({ cls: C("entry-what"), text: r.what });
      m.createDiv({ cls: C("muted"), text: `${everyLabel(r.every).toLowerCase()} · ${r.count} times · last ${niceDate(r.last.date, today)} · ${r.last.account}` });
      row.createDiv({ cls: C("num"), text: this.cur(Math.abs(r.last.amount)) });
      const acts = card.createDiv({ cls: C("chips") });
      button(acts, "Make it a bill", { icon: "repeat", label: `Make ${r.what} a bill`, on: () => void (async () => {
        const { path: _p, line: _l, raw: _r, ...e } = r.last;
        const b = repeatOf(e, r.every, today, d.bills.map((x) => x.key));
        await this.plugin.store.createNote("bills", b.name, billFm(b));
        new Notice(`${b.name} is a bill now: ${everyLabel(r.every).toLowerCase()}. The next one posts itself.`);
      })() });
      button(acts, "Not a bill", { label: `${r.what} isn't a bill`, on: () => void this.plugin.store.notABill(r.what) });
    }
  }

  /** Bills that come round less often than monthly: what to put by, and whether their pots hold it. */
  private drawSetAside(body: HTMLElement, d: Data, today: string): void {
    const all = setAsides(d.bills, today);
    if (!all.length) return;
    const card = body.createDiv({ cls: C("card") });
    const head = card.createDiv({ cls: C("card-head") });
    head.createDiv({ cls: C("card-title"), text: "Set aside" });
    head.createDiv({ cls: C("num"), text: `${this.cur(all.reduce((t, s) => t + s.perMonth, 0))} a month` });
    card.createDiv({ cls: C("muted"), text: "Bills that come less often than monthly. Put this much by each month and it's there on the day." });
    for (const g of byPot(all)) {
      const box = card.createDiv({ cls: C("aside-pot") });
      const a = g.pot ? findAccount(d.ix, g.pot) : null;
      const h = box.createDiv({ cls: C("row") });
      h.createDiv({ cls: [C("entry-what"), C("grow")], text: a ? potLabel(a) : g.pot || "Not kept anywhere yet" });
      if (g.pot) {
        const held = a ? balance(a, d.rows, today) : null;
        if (held === null) h.createDiv({ cls: C("muted"), text: a ? "no balance yet" : "no such account" });
        else {
          const short = g.shouldHave - held;
          h.createDiv({ cls: [C("num"), ...(short > 0 ? ["is-short"] : [])], text: short > 0 ? `${this.cur(short)} short` : "enough" });
          box.createDiv({ cls: C("muted"), text: `Holds ${this.cur(held)}; should have ${this.cur(g.shouldHave)} by now${short > 0 ? "" : ` (${this.cur(-short)} spare)`}.` });
        }
      } else box.createDiv({ cls: C("muted"), text: "Open a bill and pick where its money is put by." });
      for (const s of g.items) {
        const r = box.createDiv({ cls: C("entry") });
        const m = r.createDiv({ cls: C("grow") });
        m.createDiv({ text: s.bill.name });
        m.createDiv({ cls: C("muted"), text: `${this.cur(s.bill.amount)} on ${niceDate(s.next, today)} · ${this.cur(s.shouldHave)} by now` });
        r.createDiv({ cls: C("num"), text: `${this.cur(s.perMonth)}/mo` });
        tappable(r, `${s.bill.name}: ${this.cur(s.perMonth)} a month, ${this.cur(s.shouldHave)} by now. Open it`, () => new BillModal(this.app, this.plugin, s.bill).open());
      }
    }
  }

  private drawBills(body: HTMLElement, d: Data): void {
    const today = todayISO();
    const live = d.bills.filter((b) => b.active);
    const top = body.createDiv({ cls: [C("card"), C("hero")] });
    const month = upcoming(live, today, monthEnd(monthOf(today)));
    const out = month.filter((u) => u.bill.kind === "bill").reduce((s, u) => s + u.amount, 0);
    top.createDiv({ cls: C("muted"), text: `Bills still to come in ${monthName(monthOf(today)).split(" ")[0]}` });
    top.createDiv({ cls: C("hero-figure"), text: this.cur(out) });
    const bills = live.filter((b) => b.kind === "bill");
    if (bills.length) top.createDiv({ cls: C("muted"), text: `${this.cur(bills.reduce((s, b) => s + monthly(b), 0))} a month on average · ${this.cur(bills.reduce((s, b) => s + yearly(b), 0))} a year` });
    const acts = top.createDiv({ cls: C("chips") });
    button(acts, "Add a bill", { icon: "plus", on: () => new BillModal(this.app, this.plugin, null).open() });
    moreBtn(acts, "Add income or a transfer", () => [
      { title: "Add income", icon: "arrow-down-left", run: () => new BillModal(this.app, this.plugin, null, "income").open() },
      { title: "Add a regular transfer", icon: "arrow-right-left", run: () => new BillModal(this.app, this.plugin, null, "transfer").open() },
    ], C("icon-btn"));

    const drafts = d.bills.filter((b) => !b.active && !b.lastPosted);
    if (drafts.length) {
      const c = body.createDiv({ cls: C("card") });
      c.createDiv({ cls: C("card-title"), text: "To confirm" });
      c.createDiv({ cls: C("muted"), text: "Nothing is posted until you've checked the amount and date." });
      for (const b of drafts) this.billRow(c, b, d, today);
    }
    this.drawRepeats(body, d, today);
    this.drawSetAside(body, d, today);
    const cols = body.createDiv({ cls: C("cols") });
    const soon = upcoming(live, today, addDays(today, 31));
    const c = cols.createDiv().createDiv({ cls: C("card") });
    c.createDiv({ cls: C("card-title"), text: "Next 31 days" });
    if (!soon.length) c.createDiv({ cls: C("muted"), text: "Nothing coming up." });
    for (const u of soon) {
      const r = c.createDiv({ cls: C("entry") });
      const m = r.createDiv({ cls: C("grow") });
      m.createDiv({ cls: C("entry-what"), text: u.bill.name });
      m.createDiv({ cls: C("muted"), text: [dayLabel(u.date, today), u.bill.kind === "transfer" ? `to ${u.bill.to}` : u.bill.account, u.bill.varies ? "amount varies" : ""].filter(Boolean).join(" · ") });
      r.createDiv({ cls: [C("num"), ...(u.bill.kind === "income" ? ["is-in"] : u.bill.kind === "transfer" ? ["is-move"] : [])], text: `${u.bill.kind === "income" ? "+" : ""}${this.cur(u.amount)}` });
      if (u === soon.find((x) => x.bill === u.bill)) iconButton(r, "skip-forward", `Skip ${u.bill.name} on ${niceDate(u.date)}`, () => void this.plugin.store.skip(u.bill, u.date));
    }
    const side = cols.createDiv();
    for (const [k, title] of [["bill", "Bills"], ["income", "Income"], ["transfer", "Regular transfers"]] as [BillKind, string][]) {
      const list = live.filter((b) => b.kind === k).sort((a, b) => yearly(b) - yearly(a));
      if (!list.length) continue;
      const g = side.createDiv({ cls: C("card") });
      g.createDiv({ cls: C("card-title"), text: title });
      for (const b of list) this.billRow(g, b, d, today);
    }
    const off = d.bills.filter((b) => !b.active && b.lastPosted);
    if (off.length) {
      const det = side.createEl("details", { cls: C("card") });
      det.createEl("summary", { text: `Stopped (${off.length})` });
      for (const b of off) this.billRow(det, b, d, today);
    }
  }
  private billRow(parent: HTMLElement, b: Bill, d: Data, today: string): void {
    const r = parent.createDiv({ cls: C("entry") });
    const m = r.createDiv({ cls: C("grow") });
    m.createDiv({ cls: C("entry-what"), text: b.name });
    const next = b.active ? nextDate(b, today) : null;
    const bits = [everyLabel(b.every), next ? `next ${niceDate(next, today)}` : b.active ? "ended" : b.lastPosted ? "stopped" : "draft"];
    if (b.every.unit !== "month" || b.every.n !== 1) bits.push(`${this.cur(monthly(b))} a month`);
    if (b.forJoint) bits.push("for joint");
    if (b.renews && b.renews >= today) bits.push(`${b.trial ? "trial ends" : "contract ends"} ${niceDate(b.renews, today)}`);
    m.createDiv({ cls: C("muted"), text: bits.join(" · ") });
    const ch = priceChange(b, d.rows);
    if (ch) {
      const up = ch.to > ch.from;
      m.createDiv({ cls: [C("badge"), ...(up && b.kind === "bill" ? ["is-warn"] : [])], text: `${up ? "↑ up" : "↓ down"} ${this.cur(Math.abs(ch.to - ch.from))} ${ch.date ? `since ${niceDate(ch.date, today)}` : "from the next one"}` });
    }
    r.createDiv({ cls: C("num"), text: b.amount ? this.cur(b.amount) : "–" });
    tappable(r, `Edit ${b.name}`, () => new BillModal(this.app, this.plugin, b).open());
  }

  // ── Worth ─────────────────────────────────────────────────────────────────

  /** Products whose lots are shown, by metal and name; kept while the view redraws. */
  private openProducts = new Set<string>();
  /** The holdings filters: for this view while it's open, so a forgotten filter can't hide metal next week. */
  private metalFilter: LotFilter = NO_FILTER;
  private drawMetals(body: HTMLElement, d: Data): void {
    const today = todayISO();
    const now = new Date();
    const prices = this.plugin.spot;
    const spot = this.plugin.store.spot();
    const t = metalTotals(d.lots, d.disposals, today, spot);
    const sort: SortKey = SORTS.find(([k]) => k === this.app.loadLocalStorage(METALS_SORT))?.[0] ?? "product";
    const groups = holdingGroups(d.lots, d.disposals, today, sort, spot);
    const held = groups.map((g) => g.metal);
    // Only here, only for the metals held, and only when the last prices are too old: never on a timer.
    if (prices.on && this.plugin.store.isOpen) void prices.refresh(held);
    const cache = prices.cache();
    const minutes = this.plugin.settings.spotMinutes;
    const quotes = held.map((m) => cache?.quotes.find((q) => q.metal === m && q.currency === SPOT_CURRENCY)).filter((q): q is SpotQuote => !!q);
    const stale = quotes.some((q) => !isCurrent(q, cache!.fetchedAt, now, minutes));
    const signed = (p: number) => `${p < 0 ? "−" : "+"}${this.cur(Math.abs(p))}`;
    const pct = (p: number | null) => (p === null ? "–" : `${p < 0 ? "−" : "+"}${(Math.abs(p) * 100).toFixed(1)}%`);

    // The four figures. Without a price for every metal held, melt value and its gain stay empty.
    const band = body.createDiv({ cls: [C("card"), C("metal-band")] });
    const fig = (label: string, text: string, note: string, cls = "") => {
      const f = band.createDiv({ cls: C("metal-figure") });
      f.createDiv({ cls: C("muted"), text: label });
      f.createDiv({ cls: [C("hero-figure"), ...(cls ? [cls] : [])], text });
      if (note) f.createDiv({ cls: C("muted"), text: note });
    };
    const why = !prices.on ? "Prices are off" : prices.fetching && !quotes.length ? "Fetching prices…" : t.unpriced.length ? `No price for ${t.unpriced.join(" or ")}` : "";
    const melt = held.length ? t.melt : null;
    fig("Cost basis", this.cur(t.cost), `${t.items} item${t.items === 1 ? "" : "s"} held, all in`);
    fig("Melt value", melt === null ? "–" : this.cur(melt), melt === null ? why : stale ? "At an out-of-date price" : "At today's spot", melt !== null && stale ? C("is-stale") : "");
    const gain = melt === null ? null : melt - t.cost;
    fig("Unrealised gain", gain === null ? "–" : signed(gain), gain === null ? why : `${pct(t.cost ? gain / t.cost : null)} on cost${stale ? ", at an out-of-date price" : ""}`, gain === null ? "" : stale ? C("is-stale") : gain < 0 ? "is-over" : C("good"));
    fig("Realised gain", t.sales ? signed(t.realised) : "–", t.sales ? `From ${t.sales} sale${t.sales === 1 ? "" : "s"}, ever` : "Nothing sold yet");

    // Where the prices came from, and how old they are. An old price is said to be old, never passed off as today's.
    const line = band.createDiv({ cls: C("metal-spot") });
    if (!prices.on) line.createDiv({ cls: C("muted"), text: "Prices are off in settings: figures are what you paid." });
    else if (!held.length) line.createDiv({ cls: C("muted"), text: "Nothing held, so no prices are fetched." });
    else {
      if (quotes.length) {
        line.createDiv({ text: quotes.map((q) => `${q.metal[0].toUpperCase()}${q.metal.slice(1)} ${this.cur(Math.round(q.pricePerOzt))}/ozt`).join(" · ") });
        const oldest = quotes.reduce((a, q) => (q.asOf < a ? q.asOf : a), quotes[0].asOf);
        const src = [...new Set(quotes.map((q) => q.source))].join(", ");
        const fx = quotes.find((q) => q.fx)?.fx;
        const when = stale ? `Out of date: spot as of ${ageWords(oldest, now)}` : `Spot as of ${new Date(oldest).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} (${ageWords(oldest, now)})`;
        line.createDiv({ cls: stale ? C("is-stale") : C("muted"), text: `${when} · ${src}${fx ? `, converted from ${fx.from} at ${fx.rate}` : ""}` });
      } else if (!prices.fetching) line.createDiv({ cls: C("muted"), text: "No prices yet." });
      if (prices.fetching) line.createDiv({ cls: C("muted"), text: "Fetching prices…" });
      // Said once, here, quietly: the next tap of Refresh tries again.
      if (cache?.error && !prices.fetching) line.createDiv({ cls: C("muted"), text: `Couldn't refresh ${ageWords(cache.error.at, now)}: ${cache.error.message}` });
    }
    const chips = band.createDiv({ cls: C("chips") });
    button(chips, "Add a purchase", { icon: "plus", label: "Add a metal purchase", on: () => new MetalLotModal(this.app, this.plugin, null).open() });
    if (held.length) button(chips, "Record a sale", { icon: "hand-coins", label: "Record a sale of metal", on: () => new SaleModal(this.app, this.plugin).open() });
    if (prices.on && held.length) {
      const r = iconButton(chips, "refresh-cw", prices.fetching ? "Fetching prices" : "Fetch prices now", () => void prices.refresh(held, true));
      r.disabled = prices.fetching;
    }

    const card = body.createDiv({ cls: C("card") });
    const head = card.createDiv({ cls: C("card-head") });
    head.createDiv({ cls: C("card-title"), text: "Holdings" });
    const pick = head.createEl("select", { cls: ["dropdown", C("metal-sort")], attr: { "aria-label": "Sort products by" } });
    for (const [k, label] of SORTS) pick.createEl("option", { value: k, text: `Sort: ${label}` });
    pick.value = sort;
    pick.addEventListener("change", () => {
      this.app.saveLocalStorage(METALS_SORT, pick.value === "product" ? null : pick.value);
      this.render();
    });
    if (!groups.length) {
      card.createDiv({ cls: C("muted"), text: d.lots.length ? "Nothing held: everything bought has been sold." : "No metal yet. Add a purchase from its invoice." });
      if (d.lots.length) this.drawMetalExtras(body, d, spot, today);
      this.drawSales(body, d);
      return;
    }
    // Filters, each only when there's more than one thing to choose between.
    const choices = filterChoices(d.lots, d.disposals);
    const f = (this.metalFilter = validFilter(this.metalFilter, choices));
    const shown = isFiltered(f) ? holdingGroups(d.lots.filter((l) => matchesFilter(l, f)), d.disposals, today, sort, spot) : groups;
    const filters = card.createDiv({ cls: C("metal-filters") });
    const filter = (label: string, all: string, options: [string, string][], value: string, set: (v: string) => void) => {
      if (options.length < 2) return;
      const s = filters.createEl("select", { cls: ["dropdown", ...(value ? [C("is-filtered")] : [])], attr: { "aria-label": label } });
      for (const [v, text] of [["", all], ...options]) s.createEl("option", { value: v, text });
      s.value = value;
      s.addEventListener("change", () => {
        set(s.value);
        this.render();
      });
    };
    const cap = (x: string) => `${x[0].toUpperCase()}${x.slice(1)}`;
    filter("Filter by metal", "All metals", choices.metal.map((m) => [m, cap(m)]), f.metal, (v) => (this.metalFilter = { ...f, metal: v as Metal | "" }));
    filter("Filter by form", "All forms", choices.form.map((x) => [x, x === "jewellery" ? "Jewellery" : `${cap(x)}s`]), f.form, (v) => (this.metalFilter = { ...f, form: v as Form | "" }));
    filter("Filter by where it's kept", "Kept anywhere", [...choices.storage.map((x): [string, string] => [x, x]), ...(choices.noPlace ? [[NO_PLACE, "No place set"] as [string, string]] : [])], f.storage, (v) => (this.metalFilter = { ...f, storage: v }));
    filter("Filter by Capital Gains Tax", "Any CGT status", choices.cgt.map((c) => [c, c === "exempt" ? "CGT exempt" : "CGT applies"]), f.cgt, (v) => (this.metalFilter = { ...f, cgt: v as CgtFilter }));
    if (!filters.childElementCount) filters.remove();
    if (isFiltered(f)) {
      const n = shown.reduce((s, g) => s + g.lines.length, 0);
      const all = groups.reduce((s, g) => s + g.lines.length, 0);
      const note = card.createDiv({ cls: [C("muted"), C("metal-filter-note")] });
      note.createSpan({ text: `Showing ${n} of ${all} products. The figures above are for everything. ` });
      button(note, "Clear filters", { icon: "x", label: "Show every product", on: () => ((this.metalFilter = NO_FILTER), this.render()) });
    }
    const table = card.createDiv({ cls: C("metal-table") });
    // Column heads on a wide screen, each one sorts; on a phone the list above does that.
    const cols = table.createDiv({ cls: [C("metal-row"), C("metal-cols")] });
    // Laid out like a product row (name, then the other five together), so the heads sit over their figures.
    const rest = createDiv({ cls: C("metal-cols-rest") });
    for (const [k, label] of SORTS) {
      const h = (k === "product" ? cols : rest).createEl("button", { cls: [C("metal-col"), C(`metal-at-${k}`), ...(k === sort ? ["is-active"] : [])], text: label });
      h.type = "button";
      h.setAttr("aria-label", `Sort by ${label}`);
      h.setAttr("aria-pressed", k === sort ? "true" : "false");
      h.addEventListener("click", () => {
        this.app.saveLocalStorage(METALS_SORT, k === "product" ? null : k);
        this.render();
      });
    }
    cols.append(rest);
    const oz = (n: number) => `${n.toFixed(3)} ozt`;
    for (const g of shown) {
      const gh = table.createDiv({ cls: [C("day"), C("metal-group")] });
      gh.createSpan({ text: `${g.metal[0].toUpperCase()}${g.metal.slice(1)} · ${oz(g.ozt)}` });
      gh.createSpan({ cls: C("num"), text: this.cur(g.melt ?? g.cost) });
      for (const l of g.lines) {
        const key = `${l.metal}|${l.product.toLowerCase()}`;
        const open = this.openProducts.has(key);
        const row = table.createDiv({ cls: [C("metal-row"), C("metal-product"), ...(open ? ["is-open"] : [])] });
        // On a phone: the name and cost, and under them the rest in small type. Wide: one column each.
        const meta = createDiv({ cls: C("metal-meta") });
        const cell = (k: string, text: string, label: string, parent: HTMLElement = meta, phoneHide = false, cls = "") => {
          const c = parent.createDiv({ cls: [C("metal-cell"), C(`metal-at-${k}`), ...(phoneHide ? [C("metal-wide-only")] : []), ...(cls ? [cls] : [])] });
          if (label) c.createSpan({ cls: C("metal-cell-label"), text: `${label} ` });
          c.createSpan({ text });
        };
        cell("product", `${open ? "▾" : "▸"} ${l.product}`, "", row);
        // A phone shows one figure by the name: what it's worth when there's a price, or what it cost.
        cell("cost-top", this.cur(l.melt ?? l.cost), "", row, false, l.melt !== null && stale ? C("is-stale") : "");
        row.append(meta);
        cell("quantity", `× ${l.quantity}`, "");
        cell("ozt", oz(l.ozt), "");
        cell("perOzt", l.perOzt === null ? "–" : `${this.cur(l.perOzt)}/ozt`, "avg");
        cell("cost", this.cur(l.cost), "cost", meta, l.melt === null);
        // At an out-of-date price, its figures are in the same colour as the warning above.
        cell("melt", l.melt === null ? "–" : this.cur(l.melt), "", meta, true, l.melt !== null && stale ? C("is-stale") : "");
        cell("gain", l.gain === null ? "–" : `${signed(l.gain)} ${pct(l.gainPct)}`, "gain", meta, l.gain === null, l.gain === null ? "" : stale ? C("is-stale") : l.gain < 0 ? "is-over" : C("good"));
        const prem = (p: number) => `${(p * 100).toFixed(1)}%`;
        cell("premium", l.premium === null ? "–" : l.premiumFrom < l.lots.length ? `${prem(l.premium)} (${l.premiumFrom} of ${l.lots.length})` : prem(l.premium), "premium");
        tappable(row, `${l.product}, ${l.quantity} held, ${oz(l.ozt)}, cost ${this.cur(l.cost)}. ${open ? "Hide" : "Show"} its purchases`, () => {
          if (open) this.openProducts.delete(key);
          else this.openProducts.add(key);
          this.render();
        });
        row.setAttr("aria-expanded", open ? "true" : "false");
        if (!open) continue;
        const lots = table.createDiv({ cls: C("metal-lots") });
        for (const h of l.lots) {
          const x = h.lot;
          const r = lots.createDiv({ cls: C("entry") });
          const m = r.createDiv({ cls: C("grow") });
          m.createDiv({ cls: C("entry-what"), text: `${niceDate(x.date, today)}${x.quantity > 1 || h.left !== x.quantity ? ` · ${h.left === x.quantity ? `× ${x.quantity}` : `${h.left} of ${x.quantity} left`}` : ""}` });
          m.createDiv({ cls: C("muted"), text: [x.dealer || "No dealer", x.orderRef ? `order ${x.orderRef}` : "", x.storage, x.cgtExempt ? "CGT exempt" : "CGT applies", x.cgtGuessed ? "a guess" : "", x.invoices.length ? "invoice" : ""].filter(Boolean).join(" · ") });
          r.createDiv({ cls: C("num"), text: this.cur(h.cost) });
          tappable(r, `${x.product} bought ${niceDate(x.date, today)}, ${this.cur(h.cost)}. Change it`, () => new MetalLotModal(this.app, this.plugin, x).open());
        }
        button(lots.createDiv({ cls: C("chips") }), "Sell some", { icon: "hand-coins", label: `Record a sale of ${l.product}`, on: () => new SaleModal(this.app, this.plugin, null, l.product).open() });
      }
    }
    if (!shown.length) table.createDiv({ cls: C("muted"), text: "Nothing held matches these filters." });
    this.drawMetalExtras(body, d, spot, today, melt !== null && stale);
    this.drawSales(body, d);
  }

  /** Under the holdings: the split by metal, cost over time, where it's kept, and lately. */
  private drawMetalExtras(body: HTMLElement, d: Data, spot: Spot, today: string, stale = false): void {
    const cap = (x: string) => `${x[0].toUpperCase()}${x.slice(1)}`;
    const t = metalTotals(d.lots, d.disposals, today, spot);
    const steps = costSteps(d.lots, d.disposals, today);
    const alloc = allocation(d.lots, d.disposals, spot);
    if (alloc.parts.length || steps.length > 1) {
      const card = body.createDiv({ cls: C("card") });
      card.createDiv({ cls: C("card-title"), text: "Breakdown" });
      // One colour per metal, always the same one, whatever else is held.
      if (alloc.parts.length > 1)
        stackBar(card, alloc.parts.map((p) => ({ name: cap(p.metal), value: p.value, share: p.share, cls: C(`metal-${p.metal}`) })), alloc.by === "melt" ? `By metal, at ${stale ? "an out-of-date" : "today's"} spot` : "By metal, at cost (no price for every metal)", this.cur);
      else if (alloc.parts.length) card.createDiv({ cls: C("muted"), text: `All ${alloc.parts[0].metal}.` });
      if (steps.length > 1) {
        stepChart(card, steps, {
          title: "Cost basis over time",
          line: "What what's held cost",
          fmt: this.cur,
          axis: this.short,
          dateWords: (iso) => niceDate(iso, today),
          mark: t.melt !== null && t.unpriced.length === 0 ? { label: stale ? "Melt value, out of date" : "Melt value now", value: t.melt } : undefined,
        });
        card.createDiv({ cls: C("muted"), text: "Cost basis only: past spot prices aren't free from the price source, so there's no value line rather than a made-up one." });
      }
    }

    const places = storageSummary(d.lots, d.disposals, spot);
    if (places.length) {
      const card = body.createDiv({ cls: C("card") });
      card.createDiv({ cls: C("card-title"), text: "Where it's kept" });
      const priced = places.every((p) => p.melt !== null);
      const head = card.createDiv({ cls: [C("metal-place"), C("metal-place-head")] });
      for (const h of ["Place", "Items", priced ? "Melt value" : "Cost"]) head.createDiv({ text: h });
      for (const p of places) {
        const r = card.createDiv({ cls: C("metal-place") });
        const name = r.createDiv();
        name.createDiv({ text: p.place || "No place set" });
        name.createDiv({ cls: C("muted"), text: [priced ? `cost ${this.cur(p.cost)}` : "", p.exempt === p.items ? "all CGT exempt" : p.exempt ? `${p.exempt} CGT exempt` : ""].filter(Boolean).join(" · ") });
        r.createDiv({ cls: C("num"), text: String(p.items) });
        r.createDiv({ cls: [C("num"), ...(priced && stale ? [C("is-stale")] : [])], text: this.cur(priced ? p.melt! : p.cost) });
      }
      if (places.length > 1) {
        const r = card.createDiv({ cls: [C("metal-place"), C("metal-place-total")] });
        r.createDiv({ text: "All" });
        r.createDiv({ cls: C("num"), text: String(places.reduce((s, p) => s + p.items, 0)) });
        r.createDiv({ cls: C("num"), text: this.cur(places.reduce((s, p) => s + (priced ? p.melt! : p.cost), 0)) });
      }
      card.createDiv({ cls: C("muted"), text: priced ? "For checking insurance cover: melt value is the metal alone; replacing coins costs more." : "At cost: there's no price for every metal yet." });
    }

    const recent = recentActivity(d.lots, salesOf(d.lots, d.disposals));
    if (recent.length) {
      const card = body.createDiv({ cls: C("card") });
      card.createDiv({ cls: C("card-title"), text: "Recent activity" });
      for (const a of recent) {
        const r = card.createDiv({ cls: C("entry") });
        const m = r.createDiv({ cls: C("grow") });
        if (a.kind === "bought") {
          const l = a.lot;
          m.createDiv({ cls: C("entry-what"), text: `Bought ${l.product}${l.quantity > 1 ? ` × ${l.quantity}` : ""}` });
          m.createDiv({ cls: C("muted"), text: [niceDate(l.date, today), l.dealer, l.orderRef ? `order ${l.orderRef}` : ""].filter(Boolean).join(" · ") });
          r.createDiv({ cls: C("num"), text: this.cur(l.pricePaidTotal) });
          tappable(r, `Bought ${l.product} on ${niceDate(l.date, today)}. Change it`, () => new MetalLotModal(this.app, this.plugin, l).open());
        } else {
          const s = a.sale;
          m.createDiv({ cls: C("entry-what"), text: `Sold ${s.product}${s.quantity > 1 ? ` × ${s.quantity}` : ""}` });
          m.createDiv({ cls: C("muted"), text: [niceDate(s.date, today), s.buyer, `${s.gain < 0 ? "loss" : "gain"} ${s.gain < 0 ? "−" : "+"}${this.cur(Math.abs(s.gain))}`].filter(Boolean).join(" · ") });
          r.createDiv({ cls: C("num"), text: this.cur(s.received) });
          tappable(r, `Sold ${s.product} on ${niceDate(s.date, today)}. Change it`, () => new SaleModal(this.app, this.plugin, s).open());
        }
      }
    }
  }

  /** Every sale, newest first, with the gain or loss on it: tap one to change or delete it. */
  private drawSales(body: HTMLElement, d: Data): void {
    const today = todayISO();
    const sales = salesOf(d.lots, d.disposals);
    if (!sales.length) return;
    const signed = (p: number) => `${p < 0 ? "−" : "+"}${this.cur(Math.abs(p))}`;
    const card = body.createDiv({ cls: C("card") });
    card.createDiv({ cls: C("card-title"), text: "Sales" });
    const y = taxYearGains(sales, today);
    if (y.sales) card.createDiv({ cls: C("muted"), text: `Tax year ${y.label}: ${signed(y.chargeable)} on items CGT applies to, ${signed(y.exempt)} on exempt ones, from ${y.sales} sale${y.sales === 1 ? "" : "s"}. A record, not the tax owed.` });
    for (const x of sales) {
      const r = card.createDiv({ cls: C("entry") });
      const m = r.createDiv({ cls: C("grow") });
      m.createDiv({ cls: C("entry-what"), text: `${niceDate(x.date, today)} · ${x.product} × ${x.quantity}` });
      const exempt = x.parts.every((p) => p.exempt) ? "CGT exempt" : x.parts.some((p) => p.exempt) ? "partly CGT exempt" : "CGT applies";
      m.createDiv({ cls: C("muted"), text: [`received ${this.cur(x.received)}`, x.fees ? `fees ${this.cur(x.fees)}` : "", x.buyer, exempt, x.parts.length > 1 ? `from ${x.parts.length} purchases` : ""].filter(Boolean).join(" · ") });
      r.createDiv({ cls: [C("num"), x.gain < 0 ? "is-over" : C("good")], text: signed(x.gain) });
      tappable(r, `Sale of ${x.quantity} ${x.product} on ${niceDate(x.date, today)}, ${x.gain < 0 ? "loss" : "gain"} ${signed(x.gain)}. Change it`, () => new SaleModal(this.app, this.plugin, x).open());
    }
  }

  private drawWorth(body: HTMLElement, d: Data): void {
    const today = todayISO();
    const total = netWorth(d.accounts, d.rows, today);
    const pts = worthOverTime(d.accounts, d.rows, today);
    const hero = body.createDiv({ cls: [C("card"), C("hero")] });
    hero.createDiv({ cls: C("muted"), text: "Net worth" });
    hero.createDiv({ cls: C("hero-figure"), text: total === null ? "–" : this.cur(total) });
    const ws = worthSplit(d.accounts, d.rows, today);
    if (ws.invested || ws.pensions || ws.owed || ws.lent) {
      const parts = [`Can reach now ${this.cur(ws.reach)}`, ws.invested ? `invested ${this.cur(ws.invested)}` : "", ws.pensions ? `pensions ${this.cur(ws.pensions)}` : "", ws.lent ? `${ws.lent > 0 ? "lent" : "borrowed"} ${this.cur(Math.abs(ws.lent))}` : "", ws.owed ? `owed ${this.cur(ws.owed)}` : ""];
      hero.createDiv({ cls: C("muted"), text: parts.filter(Boolean).join(" · ") });
    }
    const owned = this.plugin.settings.inventoryLine ? inventoryItems((this.app as unknown as { plugins?: unknown }).plugins) : null;
    if (owned) {
      const o = ownedValue(owned);
      hero.createDiv({ cls: C("muted"), text: `Things you own: ${this.cur(o.paid)} paid for ${o.items} item${o.items === 1 ? "" : "s"}${o.unpriced ? `, ${o.unpriced} without a price` : ""}. From Brewin Inventory; not in net worth.` });
    }
    const chips = createDiv({ cls: C("chips") });
    button(chips, "New account", { icon: "plus", label: "Add an account", on: () => new AccountModal(this.app, this.plugin, null).open() });
    if (d.accounts.filter((a) => !a.closed).length > 1) button(chips, "Move money", { icon: "arrow-right-left", label: "Move money between accounts", on: () => new EntryModal(this.app, this.plugin, null, { move: true }).open() });
    moreBtn(chips, "Add a pot or a person", () => [
      ...(d.accounts.some(canSplit) ? [{ title: "New pot", icon: "piggy-bank", run: () => new PotModal(this.app, this.plugin).open() }] : []),
      { title: "Lent or borrowed", icon: "users", run: () => new AccountModal(this.app, this.plugin, null, PERSON).open() },
    ], C("icon-btn"));
    if (pts.length > 1) {
      const diff = pts[pts.length - 1].total - pts[pts.length - 2].total;
      hero.createDiv({ cls: C("muted"), text: `${diff < 0 ? "↓ down" : "↑ up"} ${this.cur(Math.abs(diff))} since the end of ${monthName(pts[pts.length - 2].month).split(" ")[0]}` });
      hero.append(chips);
      lineChart(hero, pts.map((p, i) => ({ label: i === pts.length - 1 ? "Now" : monthShort(p.month, p.month.endsWith("-01")), value: p.total })), "At each month's end", this.cur, this.short);
    } else if (total === null) hero.createDiv({ cls: C("muted"), text: "Add an account and what it holds today." });
    if (!chips.parentElement) hero.append(chips);

    const cols = body.createDiv({ cls: C("cols") });
    const left = cols.createDiv();
    const acc = left.createDiv({ cls: C("card") });
    const ah = acc.createDiv({ cls: C("card-head") });
    ah.createDiv({ cls: C("card-title"), text: "Accounts" });
    const by = this.app.loadLocalStorage(ACCOUNTS_BY) === "kind" ? "kind" : "bank";
    segments(ah, "Put accounts together by", [["bank", "By bank"], ["kind", "By kind"]], by, (v) => {
      this.app.saveLocalStorage(ACCOUNTS_BY, v === "bank" ? null : v);
      this.render();
    });
    // Pots are listed under their account, not beside it.
    const open = d.accounts.filter((a) => !a.closed && !(a.potOf && findAccount(d.ix, a.potOf)?.closed === false));
    if (!open.length) acc.createDiv({ cls: C("muted"), text: "No accounts yet." });
    const mine = open.filter((a) => a.owner === "me" && a.group !== PERSON);
    const sum = (list: Account[]) => {
      const known = list.map((a) => whole(a, d.accounts, d.rows, today)).filter((b): b is number => b !== null);
      return known.length ? this.cur(known.reduce((s, b) => s + b, 0)) : "–";
    };
    if (by === "bank") {
      // Each bank a block with its colour down the side; inside, a line where the kind changes.
      for (const g of byBank(mine)) {
        const colour = g.bank === NO_BANK ? null : colourOf(d.bankColours, g.bank);
        const block = acc.createDiv({ cls: [C("bank"), ...(colour ? [C(`bank-${colour}`)] : [])] });
        const h = block.createDiv({ cls: [C("day"), C("bank-head")] });
        const total = sum(g.accounts);
        h.createSpan({ cls: C("bank-name"), text: g.bank });
        h.createSpan({ cls: C("num"), text: total });
        if (g.bank !== NO_BANK) {
          setIcon(h.createSpan({ cls: C("bank-pick") }), "palette");
          tappable(h, `${g.bank}, ${total}${colour ? `, ${colour}` : ""}. Choose its colour`, () => this.pickColour(h, g.bank, colour));
        }
        for (const run of kindRuns(g.accounts)) {
          block.createDiv({ cls: C("kind"), text: run.kind });
          for (const a of run.accounts) this.accountRow(block, a, d, today, true);
        }
      }
    } else {
      const kinds = [...new Set([...GROUPS, ...mine.map((a) => a.group)])].map((g) => ({ name: g, list: mine.filter((a) => a.group === g) })).filter((g) => g.list.length);
      for (const { name, list } of kinds) {
        const block = acc.createDiv({ cls: C("bank") });
        const h = block.createDiv({ cls: C("day") });
        h.createSpan({ text: name });
        h.createSpan({ cls: C("num"), text: sum(list) });
        for (const a of list) this.accountRow(block, a, d, today);
      }
    }
    this.drawPeople(left, d, today, open.filter((a) => a.owner === "me" && a.group === PERSON));
    this.drawIsa(left, d, today);
    this.drawProtection(left, d, today);
    const rest = open.filter((a) => a.owner !== "me");
    if (rest.length) {
      const c = left.createDiv({ cls: C("card") });
      c.createDiv({ cls: C("card-title"), text: "Not in your net worth" });
      for (const a of rest) this.accountRow(c, a, d, today);
      const owed = toSettle(d.rows, d.ix).total;
      if (owed > 0) c.createDiv({ cls: C("muted"), text: `The joint account owes you ${this.cur(owed)}.` });
    }
    const shut = d.accounts.filter((a) => a.closed);
    if (shut.length) {
      const det = left.createEl("details", { cls: C("card") });
      det.createEl("summary", { text: `Closed (${shut.length})` });
      for (const a of shut) this.accountRow(det, a, d, today);
    }

    if (!this.plugin.settings.goalsOn) return;
    const goals = cols.createDiv().createDiv({ cls: C("card") });
    const gh = goals.createDiv({ cls: C("card-head") });
    gh.createDiv({ cls: C("card-title"), text: "Goals" });
    button(gh, "Add", { icon: "plus", label: "Add a goal", on: () => new GoalModal(this.app, this.plugin, null).open() });
    if (!d.goals.length) goals.createDiv({ cls: C("muted"), text: "Nothing to save for yet. A goal adds up the accounts it's kept in." });
    this.drawGoals(goals, d, 0, true);
  }
  /** How the Metals account is valued, for its row: at which day's prices, or at cost. */
  private metalsWords(d: Data): string {
    const today = todayISO();
    const held = holdingGroups(d.lots, d.disposals, today).map((g) => g.metal);
    if (!held.length) return "nothing held";
    const spot = this.plugin.store.spot();
    if (held.some((m) => spot[m] === undefined)) return this.plugin.spot.on ? "at cost: no live price yet" : "at cost: prices off";
    const c = this.plugin.spot.cache();
    const q = held.map((m) => c?.quotes.find((x) => x.metal === m && x.currency === SPOT_CURRENCY)).filter((x): x is SpotQuote => !!x);
    const oldest = q.reduce((a, x) => (x.asOf < a ? x.asOf : a), q[0].asOf);
    const stale = q.some((x) => !isCurrent(x, c!.fetchedAt, new Date(), this.plugin.settings.spotMinutes));
    return `at spot${stale ? ", out of date" : ""} as of ${ageWords(oldest, new Date())}`;
  }
  /** How far credit at a service goes, in a few words for its row. */
  private creditWords(a: Account, d: Data, today: string): string {
    const s = creditState(a, d.rows, d.bills, today);
    if (!s.next) return "no renewals set";
    if (s.firstShort) return s.covers ? `covers ${s.covers} renewal${s.covers === 1 ? "" : "s"}, then ${this.cur(s.firstShort.short)} short` : `${this.cur(s.firstShort.short)} short on ${niceDate(s.firstShort.date, today)}`;
    return `covers ${s.covers === 1 ? "the next renewal" : `${s.covers} renewals`}, to ${niceDate(s.uses.filter((u) => u.change < 0).pop()!.date, today)}`;
  }
  /** A menu of colours for a bank, opened from its heading. */
  private pickColour(at: HTMLElement, bank: string, now: BankColour | null): void {
    const menu = new Menu();
    const swatch = (c: BankColour | null, text: string) => {
      const f = activeDocument.createDocumentFragment();
      f.createSpan({ cls: [C("swatch"), ...(c ? [C(`bank-${c}`)] : [])] });
      f.createSpan({ text });
      return f;
    };
    const set = (c: BankColour | null) => () => {
      this.plugin.store.setBankColour(bank, c).catch((e: unknown) => new Notice(`Couldn't save the colour: ${e instanceof Error ? e.message : String(e)}`));
    };
    for (const c of BANK_COLOURS) menu.addItem((i) => i.setTitle(swatch(c, c[0].toUpperCase() + c.slice(1))).setChecked(c === now).onClick(set(c)));
    menu.addSeparator();
    menu.addItem((i) => i.setTitle(swatch(null, "No colour")).setChecked(now === null).onClick(set(null)));
    const r = at.getBoundingClientRect();
    menu.showAtPosition({ x: r.left, y: r.bottom });
  }
  /** One account, with its pots under it. Under a bank's heading the kind's line above says its kind. */
  private accountRow(parent: HTMLElement, a: Account, d: Data, today: string, underBank = false): void {
    // The bar only where the row names its bank, so the colour never stands alone.
    const colour = underBank || a.owner !== "me" || a.group === PERSON ? null : colourOf(d.bankColours, a.bank);
    const r = parent.createDiv({ cls: [C("entry"), ...(colour ? [C("banked"), C(`bank-${colour}`)] : [])] });
    const m = r.createDiv({ cls: C("grow") });
    m.createDiv({ cls: C("entry-what"), text: potLabel(a) });
    const b = whole(a, d.accounts, d.rows, today);
    const last = a.typed ? a.values[a.values.length - 1]?.date : (a.checked ?? a.openingDate);
    const age = last ? daysBetween(last, today) : 0;
    m.createDiv({ cls: C("muted"), text: [underBank ? "" : a.owner === "me" ? a.bank : OWNER_LABEL[a.owner], a.metals ? this.metalsWords(d) : b === null ? "needs a balance" : `${a.typed ? "typed" : "checked"} ${age ? `${age} day${age === 1 ? "" : "s"} ago` : "today"}`, b !== null && isCredit(a) && !a.closed ? this.creditWords(a, d, today) : ""].filter(Boolean).join(" · ") });
    r.createDiv({ cls: C("num"), text: b === null ? "–" : this.cur(b) });
    tappable(r, `${a.name}${b === null ? "" : `, ${this.cur(b)}`}`, () => new AccountModal(this.app, this.plugin, a).open());
    const pots = potsOf(a, d.accounts).filter((x) => !x.closed || balance(x, d.rows, today));
    if (!pots.length) return;
    const box = parent.createDiv({ cls: C("pots") });
    const row = (name: string, own: Account, quiet = false) => {
      const at = balance(own, d.rows, today);
      const line = box.createDiv({ cls: C("entry") });
      line.createDiv({ cls: [C("grow"), C("entry-what"), ...(quiet ? [C("muted")] : [])], text: name });
      line.createDiv({ cls: [C("num"), ...(quiet ? [C("muted")] : [])], text: at === null ? "–" : this.cur(at) });
      tappable(line, `${name}${at === null ? "" : `, ${this.cur(at)}`}`, () => new AccountModal(this.app, this.plugin, own).open());
    };
    for (const x of pots) row(x.name, x);
    row("Not in a pot", a, true);
  }
  private drawGoals(parent: HTMLElement, d: Data, extra: number, all = false): void {
    const today = todayISO();
    const perMonth = monthlySpending(averageMonths(d.rows, today), d.rows, d.ix, d.cats);
    const sorted = sortGoals(d.goals).map((g) => ({ ...g, target: targetOf(g, perMonth) }));
    const goals = sorted.filter((g) => g.active && !g.done);
    // What-if money goes to the first goal not yet reached.
    const first = goals.find((g) => !goalProgress(g, d.rows, d.bills, d.ix, today).reached);
    for (const [i, g] of goals.entries()) {
      const plain = goalProgress(g, d.rows, d.bills, d.ix, today);
      const p = extra && g === first ? goalProgress(g, d.rows, d.bills, d.ix, today, extra) : plain;
      const c = parent.createDiv({ cls: C("cat") });
      const h = c.createDiv({ cls: C("row") });
      h.createDiv({ cls: C("grow"), text: g.months ? `${g.name} · ${g.months} months of spending` : g.name });
      h.createDiv({ cls: C("num"), text: `${this.cur(p.saved)} of ${this.short(g.target)}` });
      if (all && goals.length > 1) {
        const move = (to: number) => {
          const next = [...goals];
          next.splice(to, 0, next.splice(i, 1)[0]);
          void this.plugin.store.orderGoals([...next, ...sorted.filter((x) => !goals.includes(x))]);
        };
        if (i > 0) iconButton(h, "arrow-up", `Move ${g.name} up`, () => move(i - 1));
        if (i < goals.length - 1) iconButton(h, "arrow-down", `Move ${g.name} down`, () => move(i + 1));
      }
      meter(c, p.percent, `${g.name}: ${Math.round(p.percent)}% saved`, "ok");
      const when = (m: string | null) => (m ? monthName(m) : "not at this rate");
      const bits = p.reached ? ["Reached"] : [`${this.cur(p.monthly)} a month goes in`, extra && p.month !== plain.month ? `${when(p.month)} instead of ${when(plain.month)}` : when(p.month)];
      if (!p.reached && g.by) bits.push(p.onTrack ? `on track for ${monthName(g.by.slice(0, 7))}` : `needs ${this.cur(p.needed ?? 0)} a month for ${monthName(g.by.slice(0, 7))}`);
      c.createDiv({ cls: C("muted"), text: bits.join(" · ") });
      tappable(c, `Edit ${g.name}`, () => new GoalModal(this.app, this.plugin, d.goals.find((x) => x.path === g.path) ?? g).open());
    }
    if (!all) return;
    for (const [title, list] of [["Paused", sorted.filter((g) => !g.active && !g.done)], ["Finished", sorted.filter((g) => g.done)]] as [string, Goal[]][]) {
      if (!list.length) continue;
      const det = parent.createEl("details");
      det.createEl("summary", { text: `${title} (${list.length})` });
      for (const g of list) {
        const r = det.createDiv({ cls: C("entry") });
        r.createDiv({ cls: [C("grow"), C("entry-what")], text: g.name });
        r.createDiv({ cls: C("muted"), text: g.done ? niceDate(g.done, today) : this.short(g.target) });
        tappable(r, `${title}: ${g.name}. Open`, () => new GoalModal(this.app, this.plugin, d.goals.find((x) => x.path === g.path) ?? g).open());
      }
    }
  }

  // ── Ahead ─────────────────────────────────────────────────────────────────

  /** Money lent to people or borrowed from them, and settling it with a move. */
  private drawPeople(parent: HTMLElement, d: Data, today: string, people: Account[]): void {
    if (!people.length) return;
    const card = parent.createDiv({ cls: C("card") });
    const head = card.createDiv({ cls: C("card-head") });
    head.createDiv({ cls: C("card-title"), text: "People" });
    button(head, "Add", { icon: "plus", label: "Add someone you lend to or borrow from", on: () => new AccountModal(this.app, this.plugin, null, PERSON).open() });
    card.createDiv({ cls: C("muted"), text: "Lending and paying back are moves, so they're neither spending nor income." });
    const home = d.accounts.find((a) => a.owner === "me" && a.spendable && !a.closed && !a.potOf && a.group === "Current");
    for (const p of people) {
      const b = balance(p, d.rows, today) ?? 0;
      const r = card.createDiv({ cls: C("entry") });
      const m = r.createDiv({ cls: C("grow") });
      m.createDiv({ cls: C("entry-what"), text: p.name });
      m.createDiv({ cls: C("muted"), text: b > 0 ? "owes you" : b < 0 ? "you owe them" : "square" });
      r.createDiv({ cls: [C("num"), ...(b < 0 ? ["is-short"] : [])], text: this.cur(Math.abs(b)) });
      tappable(r, `${p.name}: ${b > 0 ? `owes you ${this.cur(b)}` : b < 0 ? `you owe ${this.cur(-b)}` : "square"}. Open`, () => new AccountModal(this.app, this.plugin, p).open());
      const acts = card.createDiv({ cls: C("chips") });
      button(acts, "Lend", { icon: "arrow-up-right", label: `Lend ${p.name} money`, on: () => new EntryModal(this.app, this.plugin, null, { move: true, account: home?.name, to: p.name, what: `Lent to ${p.name}` }).open() });
      if (b) button(acts, "Settle", { icon: "check", label: `Settle up with ${p.name}`, on: () => new EntryModal(this.app, this.plugin, null, b > 0
        ? { move: true, account: p.name, to: home?.name, amount: b, what: `${p.name} paid back` }
        : { move: true, account: home?.name, to: p.name, amount: -b, what: `Paid ${p.name} back` }).open() });
    }
  }

  /** Cash per banking licence against the deposit protection limit. */
  private drawProtection(parent: HTMLElement, d: Data, today: string): void {
    if (!this.plugin.settings.protectionOn) return;
    const list = perLicence(d.accounts, d.rows, today);
    if (!list.length) return;
    const limit = this.plugin.settings.protection;
    const card = parent.createDiv({ cls: C("card") });
    const head = card.createDiv({ cls: C("card-head") });
    head.createDiv({ cls: C("card-title"), text: "Deposit protection" });
    const over = list.filter((b) => b.total > limit);
    head.createDiv({ cls: C("num"), text: over.length ? `${over.length} over` : "all within" });
    for (const b of list) {
      const r = card.createDiv({ cls: C("cat") });
      const h = r.createDiv({ cls: C("row") });
      h.createDiv({ cls: C("grow"), text: b.banks.length > 1 || b.banks[0] !== b.licence ? `${b.licence} (${b.banks.join(", ")})` : b.licence });
      h.createDiv({ cls: C("num"), text: `${this.cur(b.total)} of ${this.short(limit)}` });
      const isOver = b.total > limit;
      meter(r, limit ? (b.total / limit) * 100 : 100, b.licence, isOver ? "over" : b.total > limit * 0.85 ? "near" : "ok");
      if (isOver) r.createDiv({ cls: C("muted"), text: `${this.cur(b.total - limit)} above what's protected` });
    }
    card.createDiv({ cls: C("muted"), text: "Cash per banking licence, a joint account counting half. Brands that share a licence are put together: set it on the account. The limit is in settings." });
  }

  /** This tax year's ISA allowance: paid in across all ISAs, against the limits in settings. */
  private drawIsa(parent: HTMLElement, d: Data, today: string): void {
    if (!this.plugin.settings.isaOn) return;
    if (!d.accounts.some((a) => !a.closed && isaKind(a, d.accounts))) return;
    const s = this.plugin.settings;
    const y = isaPaidIn(d.accounts, d.rows, today);
    const card = parent.createDiv({ cls: C("card") });
    const head = card.createDiv({ cls: C("card-head") });
    head.createDiv({ cls: C("card-title"), text: `ISA allowance ${y.label}` });
    head.createDiv({ cls: C("num"), text: `${this.cur(Math.max(0, s.isaTotal - y.total))} left` });
    const line = (name: string, used: number, limit: number) => {
      const r = card.createDiv({ cls: C("cat") });
      const h = r.createDiv({ cls: C("row") });
      h.createDiv({ cls: C("grow"), text: name });
      h.createDiv({ cls: C("num"), text: `${this.cur(used)} of ${this.short(limit)}` });
      const over = used > limit;
      meter(r, limit ? (used / limit) * 100 : 100, name, over ? "over" : used > limit * 0.9 ? "near" : "ok");
      if (over) r.createDiv({ cls: C("muted"), text: `${this.cur(used - limit)} over the limit` });
    };
    line("All ISAs", y.total, s.isaTotal);
    if (y.byKind.cash && s.isaCash < s.isaTotal) line("Cash ISAs", y.byKind.cash, s.isaCash);
    if (y.byKind.lifetime || d.accounts.some((a) => isaKind(a, d.accounts) === "lifetime")) line("Lifetime ISA", y.byKind.lifetime, s.isaLifetime);
    const over = overLimits(y, { total: s.isaTotal, cash: s.isaCash, lifetime: s.isaLifetime });
    if (over.length) card.createDiv({ cls: [C("callout"), "is-over"], text: `Over the limit for ${over.join(" and ")}. Check with the provider.` });
    card.createDiv({ cls: C("muted"), text: `Money moved in from outside your ISAs, ${niceDate(y.from, today)} to ${niceDate(y.to, today)}. Interest and growth don't count; taking money out doesn't give allowance back. The limits are in settings.` });
  }

  /** Savings over the next year: what goes in, and what the interest adds. */
  private drawSavingsAhead(parent: HTMLElement, d: Data, today: string): void {
    const list = savingsAhead(d.accounts, d.rows, d.bills, today);
    if (!list.length) return;
    const card = parent.createDiv({ cls: [C("card"), C("savings-ahead")] });
    const head = card.createDiv({ cls: C("card-head") });
    const title = head.createDiv({ cls: [C("card-title"), C("saved")] });
    setIcon(title.createSpan({ cls: C("saved-icon") }), "piggy-bank");
    title.createSpan({ text: "Savings and pots" });
    const interest = list.reduce((s, x) => s + x.interest, 0);
    head.createDiv({ cls: [C("num"), "is-in"], text: `+${this.cur(interest)} interest` });
    card.createDiv({ cls: C("muted"), text: "In a year, at today's rates, with the regular transfers in and out. Not in your everyday money above." });
    for (const s of list) {
      const r = card.createDiv({ cls: C("entry") });
      const m = r.createDiv({ cls: C("grow") });
      m.createDiv({ cls: [C("entry-what"), C("saved")], text: potLabel(s.account) });
      const bits = [`${this.cur(s.now)} now`, s.rate ? `${s.rate}%` : "no interest", s.perMonth ? `${s.perMonth > 0 ? "+" : "−"}${this.short(Math.abs(s.perMonth))} a month` : "", s.interest ? `+${this.cur(s.interest)} interest` : ""];
      m.createDiv({ cls: C("muted"), text: bits.filter(Boolean).join(" · ") });
      r.createDiv({ cls: [C("num"), C("saved")], text: this.cur(s.then) });
      tappable(r, `${s.account.name}: ${this.cur(s.then)} in a year. Open it`, () => new AccountModal(this.app, this.plugin, s.account).open());
    }
  }

  private drawAhead(body: HTMLElement, d: Data): void {
    const today = todayISO();
    const a = lookAhead({ today, accounts: d.accounts, ix: d.ix, rows: d.rows, bills: d.bills, cats: d.cats, other: d.other, planned: d.planned, extraSaving: this.extra });
    const low = a.months.reduce((x, m) => (m.lowest < x.lowest ? m : x), a.months[0]);
    const hero = body.createDiv({ cls: [C("card"), C("hero")] });
    hero.createDiv({ cls: C("muted"), text: "Lowest your everyday money gets in the next 12 months" });
    hero.createDiv({ cls: [C("hero-figure"), ...(low.lowest < 0 ? ["is-over"] : [])], text: this.cur(low.lowest) });
    hero.createDiv({ cls: C("muted"), text: `${low.lowest < 0 ? "Below zero around" : "Around"} ${niceDate(low.lowestDate, today)}. You have ${this.cur(a.months[0].opening)} now.` });
    lineChart(hero, [{ label: "Now", value: a.months[0].opening }, ...a.months.map((m) => ({ label: monthShort(m.month, m.month.endsWith("-01")), value: m.closing }))], "Everyday money at each month's end", this.cur, this.short);
    const basis = { budget: "Everyday spending comes from your budget.", average: "Everyday spending is your average over the last full months.", both: "Everyday spending comes from your budget, and your average where there's no budget.", none: "Everyday spending isn't in this yet: set a budget, or log a full month." }[a.basis];
    hero.createDiv({ cls: C("muted"), text: basis });
    if (a.basis === "none") button(hero, "Set a budget", { on: () => new BudgetModal(this.app, this.plugin).open() });

    const cols = body.createDiv({ cls: C("cols") });
    const left = cols.createDiv();
    const what = left.createDiv({ cls: C("card") });
    what.createDiv({ cls: C("card-title"), text: "What if you saved more?" });
    const chips = what.createDiv({ cls: C("chips") });
    for (const v of [0, 5000, 10000, 20000, 40000]) chip(chips, v ? `+${this.short(v)}` : "As now", this.extra === v, () => {
      this.extra = v;
      this.render();
    });
    if (this.extra) what.createDiv({ cls: C("muted"), text: `${this.short(this.extra)} more a month leaves ${this.cur(a.months[11].closing)} after a year${d.goals.length > 1 && this.plugin.settings.goalsOn ? ", going to your first goal" : ""}. Nothing is saved.` });
    if (this.plugin.settings.goalsOn) this.drawGoals(what, d, this.extra);

    this.drawSavingsAhead(left, d, today);
    const cards = cardPayments(d.accounts, d.rows, today);
    if (cards.length) {
      const cc = left.createDiv({ cls: C("card") });
      cc.createDiv({ cls: C("card-title"), text: "Card payments" });
      cc.createDiv({ cls: C("muted"), text: "Already in the figures above: card spending counts the day you buy." });
      for (const c of cards) {
        const r = cc.createDiv({ cls: C("entry") });
        const m = r.createDiv({ cls: C("grow") });
        m.createDiv({ cls: C("entry-what"), text: c.card.name });
        m.createDiv({ cls: C("muted"), text: [niceDate(c.date, today), c.from ? `from ${c.from}` : "", c.estimate ? "next statement, so far" : "statement"].filter(Boolean).join(" · ") });
        r.createDiv({ cls: C("num"), text: `${c.estimate ? "about " : ""}${this.cur(c.amount)}` });
      }
    }
    const plan = left.createDiv({ cls: C("card") });
    const ph = plan.createDiv({ cls: C("card-head") });
    ph.createDiv({ cls: C("card-title"), text: "Planned costs" });
    button(ph, "Add", { icon: "plus", label: "Plan a cost", on: () => new PlannedModal(this.app, this.plugin, null, addMonths(monthOf(today), 1)).open() });
    const planned = d.planned.filter((p) => !p.done).sort((x, y) => x.when.localeCompare(y.when));
    if (!planned.length) plan.createDiv({ cls: C("muted"), text: "One-offs you know are coming: a service, a holiday, presents." });
    for (const p of planned) {
      const r = plan.createDiv({ cls: C("entry") });
      const m = r.createDiv({ cls: C("grow") });
      m.createDiv({ cls: C("entry-what"), text: p.what });
      m.createDiv({ cls: C("muted"), text: [isMonth(p.when) ? monthName(p.when) : niceDate(p.when, today), p.category].filter(Boolean).join(" · ") });
      r.createDiv({ cls: C("num"), text: this.cur(p.amount) });
      tappable(r, `Edit ${p.what}`, () => new PlannedModal(this.app, this.plugin, p).open());
    }

    const list = cols.createDiv().createDiv({ cls: C("card") });
    list.createDiv({ cls: C("card-title"), text: "Month by month" });
    for (const m of a.months) {
      const det = list.createEl("details", { cls: C("ahead") });
      const sum = det.createEl("summary");
      const t = sum.createDiv({ cls: C("grow") });
      t.createDiv({ cls: C("entry-what"), text: monthName(m.month) });
      const out = m.bills + m.planned + m.everyday + m.moved + m.extra;
      const line = t.createDiv({ cls: C("muted"), text: `+${this.short(m.income)} · −${this.short(out)}${m.plannedItems.length ? ` · ${m.plannedItems.map((p) => p.what).join(", ")}` : ""}` });
      if (m.moved > 0) line.createSpan({ cls: C("saved"), text: ` · saved ${this.short(m.moved)}` });
      sum.createDiv({ cls: [C("num"), ...(m.closing < 0 ? ["is-over"] : [])], text: this.cur(m.closing) });
      const row = (label: string, v: number, always = false, saved = false) => {
        if (!v && !always) return;
        const r = det.createDiv({ cls: [C("row"), ...(saved ? [C("saved-row")] : [])] });
        if (saved) r.createDiv({ cls: C("grow") }).createSpan({ cls: C("saved-label"), text: label });
        else r.createDiv({ cls: C("grow"), text: label });
        r.createDiv({ cls: C("num"), text: this.cur(v) });
      };
      row("Start with", m.opening, true);
      row("Income", m.income);
      row("Bills", -m.bills);
      row("Moved to savings and others", -m.moved, false, true);
      for (const p of m.plannedItems) row(p.what, -p.amount);
      row("Everyday spending", -m.everyday);
      row("What-if saving", -m.extra);
      row("End with", m.closing, true);
      det.createDiv({ cls: [C("muted"), ...(m.lowest < 0 ? ["is-over"] : [])], text: `Lowest: ${this.cur(m.lowest)} around ${niceDate(m.lowestDate, today)}` });
    }
  }
}
