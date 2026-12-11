import { App, Platform, PluginSettingTab, SettingDefinition, SettingDefinitionItem } from "obsidian";
import { readRule } from "./needs";
import { plainMoney, toPence } from "./money";
import { group, note, settingRow } from "./settingDefs";
import { BudgetModal } from "./recordModals";
import { NewCodeModal, NewPasswordModal, TurnOffModal, TurnOnModal } from "./lockModals";
import type BrewinLedgerPlugin from "./main";
import { TestBackupModal, TestCodeModal } from "./testModals";

/** How it behaves, and nothing about your money: no amounts, accounts or names are kept here. */
export interface LedgerSettings {
  folder: string;
  /** The note new ones link up to; empty: none. */
  hub: string;
  currency: string;
  postBills: boolean;
  /** Minutes unused before an encrypted ledger locks itself. */
  lockAfter: number;
  /** When the weekly money check was last done. A date, never an amount. */
  weeklyDone: string;
  /** A Brewin Habits habit ticked when something is logged by hand today. Empty: none. Only ever yes or no. */
  habit: string;
  /** Needs / wants / kept, as shares of what comes in. */
  split: string;
  /** ISA limits for a tax year, in pence: all ISAs, cash ISAs, Lifetime ISAs. */
  isaTotal: number;
  isaCash: number;
  isaLifetime: number;
  /** Deposit protection per person per banking licence, in pence. */
  protection: number;
  /** A line on the Worth tab for what Brewin Inventory says you own. */
  inventoryLine: boolean;
}
export const DEFAULT_SETTINGS: LedgerSettings = { folder: "Ledger", hub: "", currency: "£", postBills: true, lockAfter: 5, weeklyDone: "", habit: "", split: "50/30/20", isaTotal: 2000000, isaCash: 2000000, isaLifetime: 400000, protection: 12000000, inventoryLine: false };
const LOCK_AFTER = [1, 5, 15, 30, 60];
const pence = (v: unknown, d: number): number => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : d);

export function cleanSettings(raw: unknown): LedgerSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof LedgerSettings, unknown>>;
  const D = DEFAULT_SETTINGS;
  return {
    folder: typeof r.folder === "string" && r.folder.trim() ? r.folder.trim() : D.folder,
    hub: typeof r.hub === "string" ? r.hub.trim() : D.hub,
    currency: typeof r.currency === "string" ? r.currency : D.currency,
    postBills: typeof r.postBills === "boolean" ? r.postBills : D.postBills,
    lockAfter: LOCK_AFTER.includes(r.lockAfter as number) ? (r.lockAfter as number) : D.lockAfter,
    habit: typeof r.habit === "string" ? r.habit.trim() : D.habit,
    isaTotal: pence(r.isaTotal, D.isaTotal),
    isaCash: pence(r.isaCash, D.isaCash),
    isaLifetime: pence(r.isaLifetime, D.isaLifetime),
    protection: pence(r.protection, D.protection),
    inventoryLine: typeof r.inventoryLine === "boolean" ? r.inventoryLine : D.inventoryLine,
    split: typeof r.split === "string" && readRule(r.split) ? r.split.trim() : D.split,
    weeklyDone: typeof r.weeklyDone === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.weeklyDone) ? r.weeklyDone : D.weeklyDone,
  };
}

export class LedgerSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: BrewinLedgerPlugin) {
    super(app, plugin);
  }
  private text(name: string, desc: string, get: () => string, set: (v: string) => void, placeholder: string, reload = false): SettingDefinition {
    return settingRow(name, desc, (row) =>
      row.addText((t) => {
        t.setPlaceholder(placeholder).setValue(get()).onChange(async (v) => {
          set(v);
          await this.plugin.saveSettings();
        });
        // Reading a half-typed folder name would show an empty ledger.
        if (reload) t.inputEl.addEventListener("blur", () => void this.plugin.store.load());
      }),
    );
  }
  getSettingDefinitions(): SettingDefinitionItem[] {
    const s = this.plugin.settings;
    const { mode } = this.plugin.store;
    const button = (name: string, desc: string, text: string, act: () => void) => settingRow(name, desc, (row) => row.addButton((b) => b.setButtonText(text).onClick(act)));
    const again = () => this.update();
    const lock = mode === "plain"
      ? [button("Encrypt the Ledger", "Encrypts its notes and asks for a password to see them. You can turn it off again.", "Turn on", () => new TurnOnModal(this.app, this.plugin, again).open())]
      : [
          settingRow("Lock after", "How long it stays open while you aren't using it. It always locks when Obsidian closes.", (row) =>
            row.addDropdown((d) => {
              for (const n of LOCK_AFTER) d.addOption(String(n), n === 1 ? "1 minute" : `${n} minutes`);
              d.setValue(String(s.lockAfter)).onChange(async (v) => {
                s.lockAfter = Number(v);
                await this.plugin.saveSettings();
              });
            }),
          ),
          button("Password", "Needs the one you have now, or your recovery code.", "Change", () => new NewPasswordModal(this.app, this.plugin).open()),
          button("Recovery code", "Makes a new one. The old one stops working.", "New code", () => new NewCodeModal(this.app, this.plugin).open()),
          button("Test the recovery code", "Checks that the code you saved opens the Ledger. Changes nothing.", "Test", () => new TestCodeModal(this.app, this.plugin).open()),
          button("Turn encryption off", "Writes every note back as plain text. Needs the password.", "Turn off", () => new TurnOffModal(this.app, this.plugin, again).open()),
        ];
    return [
      group("Notes", [
        note("Everything about your money is in notes in this folder: a table of entries for each month, a note for each account, bill and goal, and the receipts you add. These settings hold none of it."),
        this.text("Ledger folder", "Where those notes live.", () => s.folder, (v) => (s.folder = v.trim() || DEFAULT_SETTINGS.folder), "Ledger", true),
        this.text("Links up to", "A note that new ones link to with an up property. Empty: none.", () => s.hub, (v) => (s.hub = v.trim().replace(/^\[\[|\]\]$/g, "")), "Finances"),
        this.text("Currency symbol", "Put in front of amounts.", () => s.currency, (v) => (s.currency = v), "£"),
      ]),
      group("Entries", [
        settingRow("Post bills and income", "Add an entry for each on its date. Off: they still show as coming up, and you add them yourself. An encrypted ledger posts them when you unlock it.", (row) =>
          row.addToggle((t) =>
            t.setValue(s.postBills).onChange(async (v) => {
              s.postBills = v;
              await this.plugin.saveSettings();
              await this.plugin.postDue();
            }),
          ),
        ),
        this.text("ISA allowance", "What can go into all your ISAs in a tax year. The rules change, so check it each April.", () => plainMoney(s.isaTotal), (v) => (s.isaTotal = Math.abs(toPence(v) ?? DEFAULT_SETTINGS.isaTotal)), "20000.00"),
        this.text("Cash ISA limit", "What can go into cash ISAs, within the allowance.", () => plainMoney(s.isaCash), (v) => (s.isaCash = Math.abs(toPence(v) ?? DEFAULT_SETTINGS.isaCash)), "20000.00"),
        this.text("Lifetime ISA limit", "What can go into a Lifetime ISA, within the allowance.", () => plainMoney(s.isaLifetime), (v) => (s.isaLifetime = Math.abs(toPence(v) ?? DEFAULT_SETTINGS.isaLifetime)), "4000.00"),
        settingRow("What you own", "A line on the Worth tab: what Brewin Inventory says you paid for what you own. Not added to net worth.", (row) =>
          row.addToggle((t) =>
            t.setValue(s.inventoryLine).onChange(async (v) => {
              s.inventoryLine = v;
              await this.plugin.saveSettings();
            }),
          ),
        ),
        this.text("Deposit protection", "What's protected per person, per banking licence, if a bank fails.", () => plainMoney(s.protection), (v) => (s.protection = Math.abs(toPence(v) ?? DEFAULT_SETTINGS.protection)), "120000.00"),
        this.text("Needs, wants, kept", "The shares of what comes in to aim for, such as 50/30/20.", () => s.split, (v) => (s.split = readRule(v) ? v.trim() : DEFAULT_SETTINGS.split), "50/30/20"),
        settingRow("Tick a habit", "A Brewin Habits habit ticked when you log something today, a day with nothing spent included. It's told yes or no, never an amount.", (row) =>
          row.addDropdown((dd) => {
            dd.addOption("", "None");
            for (const h of this.plugin.habitNames()) dd.addOption(h, h);
            if (s.habit && !this.plugin.habitNames().includes(s.habit)) dd.addOption(s.habit, `${s.habit} (not found)`);
            dd.setValue(s.habit).onChange(async (v) => {
              s.habit = v;
              await this.plugin.saveSettings();
            });
          }),
        ),
        settingRow("Budget and categories", "What each category may take a month, and the subcategories offered.", (row) =>
          row.addButton((b) => b.setButtonText("Edit").onClick(() => this.plugin.unlocked(() => new BudgetModal(this.app, this.plugin).open()))),
        ),
        settingRow("Phone shortcut", "Open this address from a home-screen shortcut to go straight to a new entry.", (row) =>
          row.addText((t) => {
            t.setValue("obsidian://brewin-ledger");
            t.inputEl.readOnly = true;
          }),
        ),
      ]),
      group("Password", lock),
      ...(Platform.isDesktopApp ? [group("Backups", [
        settingRow("Test the latest backup", "Opens the newest backup from this computer in memory and counts what's in it. Writes nothing.", (row) =>
          row.addButton((b) => b.setButtonText("Test").onClick(() => this.plugin.unlocked(() => new TestBackupModal(this.app, this.plugin).open()))),
        ),
      ])] : []),
    ];
  }
}
