import { App, PluginSettingTab, SettingDefinition, SettingDefinitionItem } from "obsidian";
import { group, note, settingRow } from "./settingDefs";
import { BudgetModal } from "./recordModals";
import type BrewinLedgerPlugin from "./main";

/** How it behaves, and nothing about your money: no amounts, accounts or names are kept here. */
export interface LedgerSettings {
  folder: string;
  /** The note new ones link up to; empty: none. */
  hub: string;
  currency: string;
  postBills: boolean;
}
export const DEFAULT_SETTINGS: LedgerSettings = { folder: "Ledger", hub: "", currency: "£", postBills: true };

export function cleanSettings(raw: unknown): LedgerSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof LedgerSettings, unknown>>;
  const D = DEFAULT_SETTINGS;
  return {
    folder: typeof r.folder === "string" && r.folder.trim() ? r.folder.trim() : D.folder,
    hub: typeof r.hub === "string" ? r.hub.trim() : D.hub,
    currency: typeof r.currency === "string" ? r.currency : D.currency,
    postBills: typeof r.postBills === "boolean" ? r.postBills : D.postBills,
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
    return [
      group("Notes", [
        note("Everything about your money is in notes in this folder: a table of entries for each month, and a note for each account, bill and goal. These settings hold none of it."),
        this.text("Ledger folder", "Where those notes live.", () => s.folder, (v) => (s.folder = v.trim() || DEFAULT_SETTINGS.folder), "Ledger", true),
        this.text("Links up to", "A note that new ones link to with an up property. Empty: none.", () => s.hub, (v) => (s.hub = v.trim().replace(/^\[\[|\]\]$/g, "")), "Finances"),
        this.text("Currency symbol", "Put in front of amounts.", () => s.currency, (v) => (s.currency = v), "£"),
      ]),
      group("Entries", [
        settingRow("Post bills and income", "Add an entry for each on its date. Off: they still show as coming up, and you add them yourself.", (row) =>
          row.addToggle((t) =>
            t.setValue(s.postBills).onChange(async (v) => {
              s.postBills = v;
              await this.plugin.saveSettings();
              await this.plugin.postDue();
            }),
          ),
        ),
        settingRow("Budget and categories", "What each category may take a month, and the subcategories offered.", (row) =>
          row.addButton((b) => b.setButtonText("Edit").onClick(() => new BudgetModal(this.app, this.plugin).open())),
        ),
        settingRow("Phone shortcut", "Open this address from a home-screen shortcut to go straight to a new entry.", (row) =>
          row.addText((t) => {
            t.setValue("obsidian://brewin-ledger");
            t.inputEl.readOnly = true;
          }),
        ),
      ]),
    ];
  }
}
