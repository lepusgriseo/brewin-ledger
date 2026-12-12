import { App, Platform, PluginSettingTab, SettingDefinition, SettingDefinitionItem, SettingDefinitionPage } from "obsidian";
import { readRule } from "./needs";
import { plainMoney, toPence } from "./money";
import { Defs, Heading, group, grouped, note, settingRow } from "./settingDefs";
import { BudgetModal } from "./recordModals";
import { NewCodeModal, NewPasswordModal, TurnOffModal, TurnOnModal } from "./lockModals";
import type BrewinLedgerPlugin from "./main";
import { TestBackupModal, TestCodeModal } from "./testModals";

export { DEFAULT_SETTINGS, cleanSettings } from "./settingsData";
export type { FeatureSwitch, LedgerSettings } from "./settingsData";
import { DEFAULT_SETTINGS, FeatureSwitch, LOCK_AFTER, SPOT_MINUTES } from "./settingsData";
import { PROVIDERS, providerById } from "./prices";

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
    const page = (name: string, desc: string, items: Defs, displayValue?: () => string): SettingDefinitionPage => ({ type: "page", name, desc, ...(displayValue ? { displayValue } : {}), items: grouped(items) });
    const toggle = (name: string, desc: string, key: FeatureSwitch | "postBills", after?: () => unknown) => settingRow(name, desc, (row) =>
      row.addToggle((t) =>
        t.setValue(s[key]).onChange(async (v) => {
          s[key] = v;
          await this.plugin.saveSettings();
          await after?.();
          this.update();
        }),
      ),
    );
    // A row's own condition, if it has one, still applies on top of its feature's switch.
    const onlyWhen = (items: Defs, on: () => boolean): Defs => items.map((d) => (d instanceof Heading ? d : { ...d, visible: typeof d.visible === "function" ? () => on() && (d.visible as () => boolean)() : on }));
    /** A feature's page: its switch on top, its settings under it while it's on. Off hides it; the notes stay as they are. */
    const feature = (key: FeatureSwitch, title: string, desc: string, what: string, rest: Defs = []): SettingDefinitionPage =>
      page(title, desc, [toggle(title.replace(/^\S+\s/, ""), what, key), ...onlyWhen(rest, () => s[key])], () => (s[key] ? "On" : "Off"));

    const general = [
      page("📁 Notes", "Where the Ledger's notes are, and how amounts are shown.", [
        note("Everything about your money is in notes in this folder: a table of entries for each month, a note for each account, bill, goal and payslip, and the receipts you add. These settings hold none of it."),
        this.text("Ledger folder", "Where those notes live.", () => s.folder, (v) => (s.folder = v.trim() || DEFAULT_SETTINGS.folder), "Ledger", true),
        this.text("Links up to", "A note that new ones link to with an up property. Empty: none.", () => s.hub, (v) => (s.hub = v.trim().replace(/^\[\[|\]\]$/g, "")), "Finances"),
        this.text("Currency symbol", "Put in front of amounts.", () => s.currency, (v) => (s.currency = v), "£"),
      ], () => s.folder),
      page("🧾 Entries and budget", "Bills posting themselves, the budget, and the phone shortcut.", [
        toggle("Post bills and income", "Add an entry for each on its date. Off: they still show as coming up, and you add them yourself. An encrypted ledger posts them when you unlock it.", "postBills", () => this.plugin.postDue()),
        settingRow("Budget and categories", "What each category may take a month, and the subcategories offered.", (row) =>
          row.addButton((b) => b.setButtonText("Edit").onClick(() => this.plugin.unlocked(() => new BudgetModal(this.app, this.plugin).open()))),
        ),
        settingRow("Phone shortcut", "Open this address from a home-screen shortcut to go straight to a new entry.", (row) =>
          row.addText((t) => {
            t.setValue("obsidian://brewin-ledger");
            t.inputEl.readOnly = true;
          }),
        ),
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
      ]),
      page("🔒 Password", mode === "plain" ? "Encryption is off." : "Encrypted: when it locks, the password, the recovery code.", lock, () => (mode === "plain" ? "Off" : "On")),
      ...(Platform.isDesktopApp ? [page("💾 Backups", "The copies kept on this computer.", [
        settingRow("Test the latest backup", "Opens the newest backup from this computer in memory and counts what's in it. Writes nothing.", (row) =>
          row.addButton((b) => b.setButtonText("Test").onClick(() => this.plugin.unlocked(() => new TestBackupModal(this.app, this.plugin).open()))),
        ),
      ])] : []),
    ];
    const features = [
      feature("goalsOn", "🎯 Goals", "What you're saving for, and when you'll get there.", "The Goals card on Worth, and goals in What if you saved more."),
      feature("needsOn", "⚖️ Needs, wants, kept", "What comes in, split three ways.", "The card on the Month tab.", [
        this.text("Shares to aim for", "Needs, wants and kept as shares of what comes in, such as 50/30/20.", () => s.split, (v) => (s.split = readRule(v) ? v.trim() : DEFAULT_SETTINGS.split), "50/30/20"),
      ]),
      feature("paceOn", "🏃 Spending pace", "Warns when a category is heading over its budget.", "From the 5th of the month, on the Month tab."),
      feature("shortfallOn", "⚠️ Running short", "Warns when an account may dip below zero before pay comes in, or credit at a service won't cover its next renewal.", "On the Month tab, with Move money."),
      feature("repeatsOn", "🔁 Looks like a bill", "Spending you log on a steady rhythm, offered as a bill.", "The card on the Bills tab."),
      feature("isaOn", "🏦 ISA allowance", "What's gone into your ISAs this tax year.", "The card on the Worth tab.", [
        this.text("ISA allowance", "What can go into all your ISAs in a tax year. The rules change, so check it each April.", () => plainMoney(s.isaTotal), (v) => (s.isaTotal = Math.abs(toPence(v) ?? DEFAULT_SETTINGS.isaTotal)), "20000.00"),
        this.text("Cash ISA limit", "What can go into cash ISAs, within the allowance.", () => plainMoney(s.isaCash), (v) => (s.isaCash = Math.abs(toPence(v) ?? DEFAULT_SETTINGS.isaCash)), "20000.00"),
        this.text("Lifetime ISA limit", "What can go into a Lifetime ISA, within the allowance.", () => plainMoney(s.isaLifetime), (v) => (s.isaLifetime = Math.abs(toPence(v) ?? DEFAULT_SETTINGS.isaLifetime)), "4000.00"),
      ]),
      feature("protectionOn", "🛡️ Deposit protection", "Your cash per banking licence against what's protected.", "The card on the Worth tab.", [
        this.text("Protected per licence", "What's protected per person, per banking licence, if a bank fails.", () => plainMoney(s.protection), (v) => (s.protection = Math.abs(toPence(v) ?? DEFAULT_SETTINGS.protection)), "120000.00"),
      ]),
      feature("receiptsOn", "📷 Receipts", "Pictures and PDFs kept with entries.", "Adding them to an entry. Off, entries that have them still show them."),
      feature("payslipsOn", "💼 Payslips", "Gross pay, tax, National Insurance and pension, with tax-year totals.", "The Pay page in Reports, and Add a payslip."),
      page("🪙 Metal prices", "Live spot prices for the Metals tab, and how long one is kept.", [
        note("Prices are asked for only when you open the Metals tab and the last ones are older than the time below, or when you tap Refresh there. Never when Obsidian starts, never in the background. The request names a metal and a currency, nothing else; nothing about what you hold is sent. The last prices are kept on this device only."),
        settingRow("Prices from", "Off: metal is valued at what you paid for it.", (row) =>
          row.addDropdown((d) => {
            for (const p of PROVIDERS) d.addOption(p.id, p.label);
            d.addOption("off", "Off");
            d.setValue(s.spotProvider).onChange(async (v) => {
              s.spotProvider = v;
              await this.plugin.saveSettings();
              this.plugin.redraw();
              this.update();
            });
          }),
        ),
        {
          ...settingRow("Keep a price for", "How old the last price may be before the Metals tab asks again.", (row) =>
            row.addDropdown((d) => {
              for (const n of SPOT_MINUTES) d.addOption(String(n), n < 60 ? `${n} minutes` : n === 60 ? "1 hour" : n < 1440 ? `${n / 60} hours` : "1 day");
              d.setValue(String(s.spotMinutes)).onChange(async (v) => {
                s.spotMinutes = Number(v);
                await this.plugin.saveSettings();
                this.plugin.redraw();
              });
            }),
          ),
          visible: () => s.spotProvider !== "off",
        },
      ], () => providerById(s.spotProvider)?.label.replace(/ \(.*\)$/, "") ?? "Off"),
      feature("inventoryLine", "📦 What you own", "A line from Brewin Inventory on the Worth tab.", "What Inventory says you paid for what you own. Not added to net worth."),
    ];
    return [group("General", general), group("Features", features)];
  }
}
