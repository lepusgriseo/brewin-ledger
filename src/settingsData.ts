// What the settings hold, and how a saved copy is read back. Pure.

import { readRule } from "./needs";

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
  /** Features that can be turned off: each hides its part of the Ledger, and the notes stay as they are. */
  goalsOn: boolean;
  needsOn: boolean;
  paceOn: boolean;
  shortfallOn: boolean;
  repeatsOn: boolean;
  isaOn: boolean;
  protectionOn: boolean;
  receiptsOn: boolean;
  payslipsOn: boolean;
  /** Where metal prices come from: a provider's id, or "off" for none (metal is then valued at cost). */
  spotProvider: string;
  /** Minutes a fetched price is kept before the Metals tab asks again. */
  spotMinutes: number;
}
export type FeatureSwitch = "goalsOn" | "needsOn" | "paceOn" | "shortfallOn" | "repeatsOn" | "isaOn" | "protectionOn" | "receiptsOn" | "payslipsOn" | "inventoryLine";
export const DEFAULT_SETTINGS: LedgerSettings = { folder: "Ledger", hub: "", currency: "£", postBills: true, lockAfter: 5, weeklyDone: "", habit: "", split: "50/30/20", isaTotal: 2000000, isaCash: 2000000, isaLifetime: 400000, protection: 12000000, inventoryLine: false,
  goalsOn: true, needsOn: true, paceOn: true, shortfallOn: true, repeatsOn: true, isaOn: true, protectionOn: true, receiptsOn: true, payslipsOn: true, spotProvider: "gold-api", spotMinutes: 15 };
const SWITCHES: FeatureSwitch[] = ["goalsOn", "needsOn", "paceOn", "shortfallOn", "repeatsOn", "isaOn", "protectionOn", "receiptsOn", "payslipsOn"];
export const LOCK_AFTER = [1, 5, 15, 30, 60];
export const SPOT_MINUTES = [5, 15, 30, 60, 240, 1440];
/** Ids a saved setting may name: the providers, and off. Kept here so this file stays free of the providers' code. */
export const SPOT_IDS = ["gold-api", "off"];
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
    ...(Object.fromEntries(SWITCHES.map((k) => [k, typeof r[k] === "boolean" ? r[k] : D[k]])) as Pick<LedgerSettings, Exclude<FeatureSwitch, "inventoryLine">>),
    split: typeof r.split === "string" && readRule(r.split) ? r.split.trim() : D.split,
    spotProvider: typeof r.spotProvider === "string" && SPOT_IDS.includes(r.spotProvider) ? r.spotProvider : D.spotProvider,
    spotMinutes: SPOT_MINUTES.includes(r.spotMinutes as number) ? (r.spotMinutes as number) : D.spotMinutes,
    weeklyDone: typeof r.weeklyDone === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.weeklyDone) ? r.weeklyDone : D.weeklyDone,
  };
}

