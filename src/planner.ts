// Brewin Planner, when it's on: a task made for the Ledger. Only what the caller passes goes in it.

import type { App } from "obsidian";

type PlannerApi = { version?: number; addTask: (t: { title: string; scheduled: string | null; due?: string | null; body?: string }) => Promise<string> };
/** Brewin Planner's api, when it's on and new enough to make tasks for other plugins. */
export function plannerApi(app: App): PlannerApi | null {
  const p = (app as unknown as { plugins?: { plugins?: Record<string, { api?: Partial<PlannerApi> }> } }).plugins?.plugins?.["brewin-tasks"];
  const api = p?.api;
  return api?.version === 1 && typeof api.addTask === "function" ? (api as PlannerApi) : null;
}
