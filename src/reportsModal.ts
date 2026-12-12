// Reports, in one window: the year, trends, a month in review. Worked out when opened and never saved.

import { App } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { Side } from "./ledger";
import { addMonths, monthName, monthOf, monthShort, niceDate, todayISO } from "./dates";
import { monthReview } from "./review";
import { matchPay, payTotals } from "./payslip";
import { PayslipModal } from "./payslipModal";
import { ExportModal } from "./exportModal";
import { money, pounds } from "./money";
import { YearKind, yearReport, yearSpan } from "./year";
import { C, LedgerModal, button, iconButton, segments, tappable } from "./ui";
import { Pick, trend } from "./trend";
import { lineChart } from "./charts";
import { SearchModal } from "./searchModal";
import { EntryModal } from "./entryModal";

export type ReportKind = "review" | "year" | "trends" | "pay";
const PAGES: [ReportKind, string][] = [["review", "Month"], ["year", "Year"], ["trends", "Trends"], ["pay", "Pay"]];

export class ReportsModal extends LedgerModal {
  private yearKind: YearKind = "calendar";
  private yearOf = todayISO();
  private side: Side = "mine";
  private span = 12;
  /** The month reviewed: the last full one, unless one is asked for. */
  private month = addMonths(monthOf(todayISO()), -1);
  constructor(app: App, private plugin: BrewinLedgerPlugin, private page: ReportKind = "review", private pick: Pick | null = null, month?: string) {
    super(app, "Reports", "reports-window");
    if (month) this.month = month;
  }
  onOpen(): void {
    this.draw();
  }
  private cur = (p: number): string => money(p, this.plugin.settings.currency);
  private short = (p: number): string => pounds(p, this.plugin.settings.currency);

  private draw(): void {
    const el = this.contentEl;
    el.empty();
    const pages = PAGES.filter(([k]) => k !== "pay" || this.plugin.settings.payslipsOn);
    if (this.page === "pay" && !this.plugin.settings.payslipsOn) this.page = "review";
    if (pages.length > 1) segments(el, "Report", pages, this.page, (p) => {
      this.page = p;
      this.draw();
    });
    const body = el.createDiv({ cls: C("report") });
    button(el, "Export entries", { icon: "download", cls: C("link"), label: "Export entries and receipts as a .zip", on: () => {
      this.close();
      new ExportModal(this.app, this.plugin).open();
    } });
    if (this.page === "review") this.drawReview(body);
    else if (this.page === "trends") this.drawTrends(body);
    else if (this.page === "pay") this.drawPay(body);
    else this.drawYear(body);
  }

  private drawReview(el: HTMLElement): void {
    const { store } = this.plugin;
    const d = store.data();
    const today = todayISO();
    const nav = el.createDiv({ cls: C("nav") });
    const go = (n: number) => {
      this.month = addMonths(this.month, n);
      this.draw();
    };
    iconButton(nav, "chevron-left", "Month before", () => go(-1));
    nav.createDiv({ cls: C("nav-title"), text: monthName(this.month) });
    iconButton(nav, "chevron-right", "Month after", () => go(1)).disabled = this.month >= monthOf(today);
    const r = monthReview(this.month, this.side, d.rows, d.ix, store.catsAt);
    if (!r.income && !r.spent) return void el.createDiv({ cls: C("muted"), text: "Nothing logged in this month." });
    if (this.month === monthOf(today)) el.createDiv({ cls: C("muted"), text: "This month isn't over: so far." });

    const tiles = el.createDiv({ cls: C("tiles") });
    const tile = (label: string, now: number, before: number, good: "up" | "down") => {
      const t = tiles.createDiv({ cls: C("tile") });
      t.createDiv({ cls: C("muted"), text: label });
      t.createDiv({ cls: C("tile-figure"), text: this.cur(now) });
      if (!before) return;
      const diff = now - before;
      const better = good === "up" ? diff >= 0 : diff <= 0;
      if (Math.abs(diff) < 100) return void t.createDiv({ cls: C("muted"), text: `about the same as ${monthShort(addMonths(this.month, -1))}` });
      t.createDiv({ cls: [C("muted"), better ? C("good") : C("worse")], text: `${diff >= 0 ? "↑" : "↓"} ${this.short(Math.abs(diff))} on ${monthShort(addMonths(this.month, -1))}` });
    };
    tile("Came in", r.income, r.before.income, "up");
    tile("Spent", r.spent, r.before.spent, "down");
    tile("Kept", r.kept, r.before.kept, "up");
    if (r.rate !== null) {
      const t = tiles.createDiv({ cls: C("tile") });
      t.createDiv({ cls: C("muted"), text: "Savings rate" });
      t.createDiv({ cls: C("tile-figure"), text: `${r.rate}%` });
      if (r.before.rate !== null) t.createDiv({ cls: C("muted"), text: `${r.before.rate}% in ${monthShort(addMonths(this.month, -1))}` });
    }

    const card = (title: string) => {
      const c = el.createDiv({ cls: C("card") });
      c.createDiv({ cls: C("card-title"), text: title });
      return c;
    };
    if (r.changes.length) {
      const c = card("What changed");
      for (const x of r.changes) {
        const row = c.createDiv({ cls: C("entry") });
        const m = row.createDiv({ cls: C("grow") });
        m.createDiv({ cls: C("entry-what"), text: x.name });
        m.createDiv({ cls: C("muted"), text: `${x.now > x.usual ? "up" : "down"} from about ${this.short(x.usual)} a month` });
        row.createDiv({ cls: C("num"), text: this.cur(x.now) });
        tappable(row, `${x.name}: ${this.cur(x.now)}, usually about ${this.short(x.usual)}. Its trend`, () => {
          this.pick = { kind: "category", name: x.name };
          this.page = "trends";
          this.draw();
        });
      }
    }
    if (r.biggest.length) {
      const c = card("Biggest costs");
      for (const x of r.biggest) {
        const row = c.createDiv({ cls: C("entry") });
        const m = row.createDiv({ cls: C("grow") });
        m.createDiv({ cls: C("entry-what"), text: x.what || x.category });
        m.createDiv({ cls: C("muted"), text: [niceDate(x.date, today), x.category].join(" · ") });
        row.createDiv({ cls: C("num"), text: this.cur(x.amount) });
        tappable(row, `Open ${x.what || "entry"}, ${niceDate(x.date, today)}`, () => {
          this.close();
          new EntryModal(this.app, this.plugin, x).open();
        });
      }
    }
    const rc = card("Price rises");
    if (!r.rises.length) rc.createDiv({ cls: C("muted"), text: "None: regular payments cost what they did." });
    for (const x of r.rises) {
      const row = rc.createDiv({ cls: C("entry") });
      const m = row.createDiv({ cls: C("grow") });
      m.createDiv({ cls: C("entry-what"), text: x.what });
      m.createDiv({ cls: C("muted"), text: `was ${this.cur(x.was)} · ${niceDate(x.date, today)}` });
      row.createDiv({ cls: C("num"), text: `↑ ${this.cur(x.now)}` });
    }
    el.createDiv({ cls: C("muted"), text: `${r.daysLogged} day${r.daysLogged === 1 ? "" : "s"} logged. Worked out when you open it; nothing is saved.` });
  }

  private payYear = todayISO();
  private drawPay(el: HTMLElement): void {
    const d = this.plugin.store.data();
    const t = payTotals(d.payslips, this.payYear);
    const nav = el.createDiv({ cls: C("nav") });
    const go = (n: number) => {
      this.payYear = `${Number(this.payYear.slice(0, 4)) + n}${this.payYear.slice(4)}`;
      this.draw();
    };
    iconButton(nav, "chevron-left", "Tax year before", () => go(-1));
    nav.createDiv({ cls: C("nav-title"), text: `Tax year ${t.label}` });
    iconButton(nav, "chevron-right", "Tax year after", () => go(1)).disabled = t.to >= todayISO();
    button(el, "Add a payslip", { icon: "plus", cta: true, on: () => {
      this.close();
      new PayslipModal(this.app, this.plugin).open();
    } });
    if (!t.slips.length) return void el.createDiv({ cls: C("muted"), text: d.payslips.length ? "No payslips in this tax year." : "Add a payslip to keep gross pay, tax, National Insurance and pension beside the pay itself, with the PDF." });
    const tiles = el.createDiv({ cls: C("tiles") });
    const tile = (label: string, v: number, sub = "") => {
      const x = tiles.createDiv({ cls: C("tile") });
      x.createDiv({ cls: C("muted"), text: label });
      x.createDiv({ cls: C("tile-figure"), text: this.cur(v) });
      if (sub) x.createDiv({ cls: C("muted"), text: sub });
    };
    const pct = (v: number) => (t.gross ? `${Math.round((v / t.gross) * 1000) / 10}% of gross` : "");
    tile("Gross pay", t.gross);
    tile("Income tax", t.tax, pct(t.tax));
    tile("National Insurance", t.ni, pct(t.ni));
    if (t.pension) tile("Pension", t.pension, pct(t.pension));
    if (t.studentLoan) tile("Student loan", t.studentLoan);
    if (t.other) tile("Other deductions", t.other);
    tile("Take-home", t.net, pct(t.net));
    el.createDiv({ cls: C("muted"), text: `${t.slips.length} payslip${t.slips.length === 1 ? "" : "s"}, ${niceDate(t.from, todayISO())} to ${niceDate(t.to, todayISO())}. Check them against your P60.` });
    const list = el.createDiv({ cls: C("card") });
    list.createDiv({ cls: C("card-title"), text: "Payslips" });
    for (const s of t.slips) {
      const r = list.createDiv({ cls: C("entry") });
      const m = r.createDiv({ cls: C("grow") });
      m.createDiv({ cls: C("entry-what"), text: s.employer || "Payslip" });
      const pay = matchPay(s, d.rows);
      m.createDiv({ cls: C("muted"), text: [niceDate(s.date, todayISO()), `gross ${this.short(s.gross)}`, pay?.receipts?.length ? "PDF kept" : "", pay ? "" : "no pay found"].filter(Boolean).join(" · ") });
      r.createDiv({ cls: C("num"), text: this.cur(s.net) });
      tappable(r, `Payslip from ${s.employer || "work"}, ${niceDate(s.date, todayISO())}. Open`, () => {
        this.close();
        new PayslipModal(this.app, this.plugin, s).open();
      });
    }
  }

  private drawTrends(el: HTMLElement): void {
    const { store } = this.plugin;
    const d = store.data();
    const today = todayISO();
    const cats = d.cats.map((c) => c.name);
    const payees = [...d.payees].sort((a, b) => b.uses - a.uses).slice(0, 60).map((p) => p.what).sort((a, b) => a.localeCompare(b));
    if (!this.pick) this.pick = cats.length ? { kind: "category", name: cats[0] } : payees.length ? { kind: "payee", name: payees[0] } : null;
    if (!this.pick) return void el.createDiv({ cls: C("muted"), text: "Nothing logged yet." });
    const sel = el.createEl("select", { cls: "dropdown", attr: { "aria-label": "Category or payee" } });
    const group = (label: string, kind: Pick["kind"], names: string[]) => {
      const g = sel.createEl("optgroup", { attr: { label } });
      for (const n of names) g.createEl("option", { text: n, value: `${kind}:${n}` });
    };
    group("Categories", "category", cats);
    group("Payees", "payee", payees);
    sel.value = `${this.pick.kind}:${this.pick.name}`;
    // A payee from long ago isn't in the list: it's added, so the one picked shows.
    if (!sel.value) {
      sel.createEl("option", { text: this.pick.name, value: `${this.pick.kind}:${this.pick.name}` });
      sel.value = `${this.pick.kind}:${this.pick.name}`;
    }
    sel.addEventListener("change", () => {
      const [kind, ...name] = sel.value.split(":");
      this.pick = { kind: kind as Pick["kind"], name: name.join(":") };
      this.draw();
    });
    segments(el, "Over", [["12", "12 months"], ["24", "24 months"]], String(this.span) as "12" | "24", (v) => {
      this.span = Number(v);
      this.draw();
    });
    const t = trend(this.pick, today, this.span, this.side, d.rows, d.ix, d.cats);
    const tiles = el.createDiv({ cls: C("tiles") });
    const tile = (label: string, value: string, sub = "") => {
      const x = tiles.createDiv({ cls: C("tile") });
      x.createDiv({ cls: C("muted"), text: label });
      x.createDiv({ cls: C("tile-figure"), text: value });
      if (sub) x.createDiv({ cls: C("muted"), text: sub });
    };
    tile("A month, on average", this.cur(t.average));
    if (t.high) tile("Highest month", this.cur(t.high.value), monthName(t.high.month));
    if (t.recent) {
      const diff = t.recent.now - t.recent.before;
      tile("Last 3 months", this.cur(t.recent.now), `${diff >= 0 ? "↑" : "↓"} ${this.short(Math.abs(diff))} on the 3 before`);
    }
    lineChart(el, t.months.map((m, i) => ({ label: monthShort(m, m.endsWith("-01")), value: t.values[i] })), "Each month", this.cur, this.short);
    const list = el.createDiv({ cls: C("card") });
    const head = list.createDiv({ cls: C("card-head") });
    head.createDiv({ cls: C("card-title"), text: `${t.rows.length} entr${t.rows.length === 1 ? "y" : "ies"}` });
    const q = this.pick.name;
    button(head, "In search", { icon: "search", label: `Search for ${q}`, on: () => {
      this.close();
      new SearchModal(this.app, this.plugin, q).open();
    } });
    for (const r of t.rows.slice(0, 25)) {
      const e = list.createDiv({ cls: C("entry") });
      const m = e.createDiv({ cls: C("grow") });
      m.createDiv({ cls: C("entry-what"), text: r.what || r.category });
      m.createDiv({ cls: C("muted"), text: [niceDate(r.date, today), this.pick.kind === "payee" ? r.category : r.what ? r.category : "", r.account].filter(Boolean).join(" · ") });
      e.createDiv({ cls: C("num"), text: this.cur(r.amount) });
      tappable(e, `Open ${r.what || "entry"}, ${niceDate(r.date, today)}`, () => {
        this.close();
        new EntryModal(this.app, this.plugin, r).open();
      });
    }
    if (t.rows.length > 25) list.createDiv({ cls: C("muted"), text: `and ${t.rows.length - 25} more in search` });
  }

  private drawYear(el: HTMLElement): void {
    const { store } = this.plugin;
    const d = store.data();
    const today = todayISO();
    segments(el, "Year", [["calendar", "Calendar year"], ["tax", "Tax year"]], this.yearKind, (k) => {
      this.yearKind = k;
      this.draw();
    });
    if (d.accounts.some((a) => a.owner === "joint")) segments(el, "Whose", [["mine", "Mine"], ["joint", "Joint"]], this.side, (s) => {
      this.side = s;
      this.draw();
    });
    const span = yearSpan(this.yearKind, this.yearOf);
    const nav = el.createDiv({ cls: C("nav") });
    const go = (n: number) => {
      const y = Number(this.yearOf.slice(0, 4)) + n;
      this.yearOf = `${y}${this.yearOf.slice(4)}`;
      this.draw();
    };
    iconButton(nav, "chevron-left", "Year before", () => go(-1));
    nav.createDiv({ cls: C("nav-title"), text: span.label });
    iconButton(nav, "chevron-right", "Year after", () => go(1)).disabled = span.months[0] > today.slice(0, 7);
    const r = yearReport(span, today < span.months[11] ? today : `${span.months[11]}-28`, this.side, d.rows, d.ix, store.catsAt);

    const top = el.createDiv({ cls: C("tiles") });
    const tile = (label: string, now: number, before: number) => {
      const t = top.createDiv({ cls: C("tile") });
      t.createDiv({ cls: C("muted"), text: label });
      t.createDiv({ cls: C("tile-figure"), text: this.cur(now) });
      const diff = now - before;
      if (before) t.createDiv({ cls: C("muted"), text: `${diff >= 0 ? "↑" : "↓"} ${this.short(Math.abs(diff))} on the year before` });
    };
    tile("Came in", r.totals.income, r.lastYear.income);
    tile("Spent", r.totals.spent, r.lastYear.spent);
    tile("Kept", r.totals.kept, r.lastYear.kept);
    if (r.gone < 12) el.createDiv({ cls: C("muted"), text: `${r.gone} month${r.gone === 1 ? "" : "s"} so far, set against the same months the year before.` });

    // Each month's spending as a bar, the figure in words for screen readers.
    const top2 = Math.max(1, ...r.spent, ...r.income);
    const bars = el.createDiv({ cls: C("bars") });
    bars.setAttr("role", "list");
    bars.setAttr("aria-label", "Spent each month");
    span.months.forEach((m, i) => {
      const b = bars.createDiv({ cls: C("bar") });
      b.setAttr("role", "listitem");
      b.setAttr("aria-label", `${monthName(m)}: spent ${this.cur(r.spent[i])}, came in ${this.cur(r.income[i])}`);
      const col = b.createDiv({ cls: C("bar-col") });
      col.createDiv({ cls: C("bar-fill") }).style.height = `${Math.round((r.spent[i] / top2) * 100)}%`;
      if (r.income[i] > 0) col.createDiv({ cls: C("bar-mark") }).style.bottom = `${Math.round((r.income[i] / top2) * 100)}%`;
      b.createDiv({ cls: C("bar-label"), text: monthShort(m, false).slice(0, 1) });
    });
    el.createDiv({ cls: C("muted"), text: "Bars: spent. The line across each: what came in." });

    const list = el.createDiv({ cls: C("card") });
    list.createDiv({ cls: C("card-title"), text: "By category" });
    for (const c of r.categories) {
      const det = list.createEl("details", { cls: C("ahead") });
      const sum = det.createEl("summary");
      const t = sum.createDiv({ cls: C("grow") });
      t.createDiv({ cls: C("entry-what"), text: c.name });
      const vs = c.lastYear ? ` · ${c.total >= c.lastYear ? "↑" : "↓"} ${this.short(Math.abs(c.total - c.lastYear))} on the year before` : "";
      t.createDiv({ cls: C("muted"), text: `${this.short(c.average)} a month${vs}` });
      sum.createDiv({ cls: C("num"), text: this.cur(c.total) });
      span.months.forEach((m, i) => {
        if (m > today.slice(0, 7)) return;
        const row = det.createDiv({ cls: C("row") });
        row.createDiv({ cls: C("grow"), text: monthName(m) });
        row.createDiv({ cls: C("num"), text: this.cur(c.byMonth[i]) });
      });
    }
    if (!r.categories.length) list.createDiv({ cls: C("muted"), text: "Nothing logged in this year." });
  }
}
