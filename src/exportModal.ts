// Export a range of entries as CSV, with their receipts, in one .zip. The copy isn't encrypted.

import { App, Notice, Platform } from "obsidian";
import type BrewinLedgerPlugin from "./main";
import { ZipFile, toCsv, zip } from "./exporter";
import { matchingName, extOf } from "./receipts";
import { taxYear } from "./isa";
import { addMonths, isISO, monthEnd, monthOf, monthStart, todayISO } from "./dates";
import { Row, same } from "./table";
import { C, LedgerModal, checkField, chip, selectField, textField } from "./ui";

export class ExportModal extends LedgerModal {
  constructor(app: App, private plugin: BrewinLedgerPlugin) {
    super(app, "Export entries");
  }
  onOpen(): void {
    const { store } = this.plugin;
    const d = store.data();
    const el = this.contentEl;
    const today = todayISO();
    const first = d.rows.reduce((m, r) => (r.date < m ? r.date : m), today);
    const last = monthOf(addMonths(monthOf(today), -1));
    const t = taxYear(today);
    const lt = taxYear(`${Number(t.from.slice(0, 4)) - 1}-06-01`);
    const presets: [string, string, string][] = [
      ["This month", monthStart(monthOf(today)), today],
      ["Last month", monthStart(last), monthEnd(last)],
      [`Tax year ${t.label}`, t.from, today],
      [`Tax year ${lt.label}`, lt.from, lt.to],
      ["Everything", first, today],
    ];
    const chips = el.createDiv({ cls: C("chips") });
    const form = el.createDiv({ cls: C("form") });
    const from = textField(form, "From", presets[1][1], { type: "date" });
    const to = textField(form, "To", presets[1][2], { type: "date" });
    for (const [label, a, b] of presets) chip(chips, label, false, () => {
      from.value = a;
      to.value = b;
      count();
    });
    const account = selectField(el, "Account", [["", "All accounts"], ...d.accounts.map((a): [string, string] => [a.name, a.name])], "");
    const withFiles = checkField(el, "With their receipts", true, "Pictures and PDFs, in a receipts folder.");
    const sum = el.createDiv({ cls: C("muted") });
    const warn = el.createDiv({ cls: [C("card"), C("attention")] });
    warn.createDiv({ cls: C("card-title"), text: "This copy isn't encrypted" });
    warn.createDiv({ text: `${store.mode === "open" ? "Your Ledger is encrypted, but this file won't be. " : ""}Anyone who has the file can read every entry in it. Save it somewhere private, not in a synced folder, and delete it when you're done.` });

    const picked = (): Row[] => {
      const a = from.value;
      const b = to.value;
      return d.rows.filter((r) => r.date >= a && r.date <= b && (!account.value || same(r.account, account.value) || (!!r.to && same(r.to, account.value))));
    };
    const count = () => {
      const rows = picked();
      const n = rows.reduce((s, r) => s + (r.receipts?.length ?? 0), 0);
      sum.setText(`${rows.length} entr${rows.length === 1 ? "y" : "ies"}${withFiles.checked && n ? `, ${n} receipt${n === 1 ? "" : "s"}` : ""}.`);
    };
    for (const x of [from, to, account, withFiles]) x.addEventListener("change", count);
    count();

    this.foot({
      text: "Export",
      act: async () => {
        if (!isISO(from.value) || !isISO(to.value) || from.value > to.value) return void new Notice("Pick a from date before the to date."), false;
        const rows = picked();
        if (!rows.length) return void new Notice("No entries in those dates."), false;
        const files: ZipFile[] = [];
        const names = new Map<string, string>();
        const taken = new Set<string>();
        let away = 0;
        if (withFiles.checked) for (const r of rows) for (const n of r.receipts ?? []) {
          if (names.has(n)) continue;
          const data = await store.readReceipt(n);
          if (!data) {
            away++;
            continue;
          }
          const name = matchingName(r, extOf(n), (x) => taken.has(x.toLowerCase()));
          taken.add(name.toLowerCase());
          names.set(n, name);
          files.push({ name: `receipts/${name}`, data: new Uint8Array(data) });
        }
        const csv = toCsv(rows, (n) => names.get(n) ?? `${n} (not on this device)`);
        const all = [{ name: "entries.csv", data: new TextEncoder().encode(csv) }, ...files];
        const name = `Ledger ${from.value} to ${to.value}.zip`;
        const file = new File([zip(all)], name, { type: "application/zip" });
        if (Platform.isMobile) {
          if (!navigator.canShare?.({ files: [file] })) return void new Notice("This phone can't pass files on from Obsidian. Export from the computer."), false;
          await navigator.share({ files: [file] }).catch(() => undefined);
        } else {
          const url = URL.createObjectURL(file);
          createEl("a", { attr: { href: url, download: name } }).click();
          window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        }
        new Notice(`Exported ${rows.length} entr${rows.length === 1 ? "y" : "ies"}${files.length ? ` and ${files.length} receipt${files.length === 1 ? "" : "s"}` : ""}.${away ? ` ${away} receipt${away === 1 ? " isn't" : "s aren't"} on this device yet and ${away === 1 ? "was" : "were"} left out.` : ""}`);
        return true;
      },
    });
  }
}
