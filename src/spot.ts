// Fetching spot prices, and keeping the last ones on this device. Asked only when the Metals tab is
// looked at and the saved prices are older than the setting, or when Refresh is tapped: never when
// Obsidian starts, never on a timer. The prices are public, so they're kept per device, out of the
// settings file (which is in git) and out of the Ledger's notes.

import { App, requestUrl } from "obsidian";
import type { LedgerSettings } from "./settingsData";
import type { Metal } from "./metals";
import { Get, SPOT_CURRENCY, SpotCache, needsFetch, providerById, readCache, spotMap, withQuotes } from "./prices";

export const SPOT_CACHE = "brewin-ledger-spot";

export class SpotPrices {
  private busy: Promise<void> | null = null;
  constructor(private app: App, private settings: () => LedgerSettings, private changed: () => void) {}

  get on(): boolean {
    return !!providerById(this.settings().spotProvider);
  }
  get fetching(): boolean {
    return !!this.busy;
  }
  cache(): SpotCache | null {
    const raw: unknown = this.app.loadLocalStorage(SPOT_CACHE);
    if (typeof raw !== "string") return null;
    try {
      return readCache(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  private save(c: SpotCache): void {
    this.app.saveLocalStorage(SPOT_CACHE, JSON.stringify(c));
  }
  /** Pence per troy ounce for each metal with a saved price, however old. */
  spot(): Partial<Record<Metal, number>> {
    return spotMap(this.cache());
  }

  /**
   * Fetches prices for these metals if the saved ones are too old (or always, with `force`). After a
   * failure it waits as long as a price is kept before trying again by itself, so a phone with no signal
   * doesn't ask every time the tab is drawn. One at a time: a second call joins the first.
   */
  refresh(metals: Metal[], force = false): Promise<void> {
    const provider = providerById(this.settings().spotProvider);
    if (!provider || !metals.length) return Promise.resolve();
    if (this.busy) return this.busy;
    const now = new Date();
    const minutes = this.settings().spotMinutes;
    const was = this.cache();
    if (!force) {
      if (!needsFetch(was, metals, now, minutes)) return Promise.resolve();
      if (was?.error && now.getTime() - Date.parse(was.error.at) < minutes * 60_000) return Promise.resolve();
    }
    const host = new URL(provider.site).host;
    // requestUrl, not fetch: it's sent from outside the page, so a price API's CORS rules don't block it.
    const get: Get = async (url) => {
      let res;
      try {
        res = await requestUrl({ url, method: "GET", throw: false });
      } catch {
        throw new Error(`Couldn't reach ${host}. No connection?`);
      }
      if (res.status !== 200) throw new Error(`${host} answered ${res.status}${res.status === 429 ? " (asked too often)" : ""}.`);
      try {
        return res.json as unknown;
      } catch {
        throw new Error(`${host} sent something that isn't a price.`);
      }
    };
    const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
    this.busy = (async () => {
      try {
        const quotes = await provider.fetchSpot(metals, SPOT_CURRENCY, get, wait);
        this.save(withQuotes(this.cache(), quotes, new Date().toISOString()));
      } catch (e) {
        const c = this.cache();
        this.save({ fetchedAt: c?.fetchedAt ?? "", quotes: c?.quotes ?? [], error: { message: (e as Error).message, at: new Date().toISOString() } });
      } finally {
        this.busy = null;
        this.changed();
      }
    })();
    this.changed();
    return this.busy;
  }
}
