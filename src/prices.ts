// Spot prices for metal: what a quote is, the providers that give them, and how old is too old. Pure:
// the request itself is passed in (`Get`), so a provider can be tested without a network.
//
// Providers change their free tiers often, so none is built into the rest of the Ledger: each is an
// entry in PROVIDERS, and adding another is one object with a `fetchSpot`.

import type { Metal } from "./metals";

/** The currency metal is valued in. Lots record theirs; all of them are pounds today. */
export const SPOT_CURRENCY = "GBP";

export interface SpotQuote {
  metal: Metal;
  currency: string;
  /**
   * Pence per troy ounce, not rounded: silver at £33.9320 a troy ounce is 3393.20. Rounding it here would
   * put up to half a penny an ounce into every melt value; `meltValue` rounds once, at the end.
   */
  pricePerOzt: number;
  /** When the provider says the price is from (ISO). */
  asOf: string;
  /** The provider said it was out of date. */
  stale: boolean;
  /** Who it came from, as shown under the figures. */
  source: string;
  /** When the price was converted from another currency: from which, and at what rate. Null: quoted directly. */
  fx: { from: string; rate: number } | null;
}

/** Asks for a URL; gives back the parsed JSON, or throws with a message fit to show. */
export type Get = (url: string) => Promise<unknown>;

export interface PriceProvider {
  id: string;
  label: string;
  /** Its own page, for the settings. */
  site: string;
  requiresKey: boolean;
  fetchSpot(metals: Metal[], currency: string, get: Get, wait: (ms: number) => Promise<void>): Promise<SpotQuote[]>;
}

const SYMBOL: Record<Metal, string> = { gold: "XAU", silver: "XAG", platinum: "XPT", palladium: "XPD" };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * One gold-api.com answer as a quote, or an error saying what was wrong with it. Nothing is guessed: a
 * missing price, a price of 0, another currency or a date that won't read is refused.
 */
export function parseGoldApi(json: unknown, metal: Metal, currency: string): SpotQuote {
  if (!isObj(json)) throw new Error("gold-api.com sent something that isn't a price.");
  const { price, currency: cur, updatedAt, exchangeRate, symbol } = json;
  if (symbol !== SYMBOL[metal]) throw new Error(`gold-api.com sent the price of ${String(symbol)}, not ${metal}.`);
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) throw new Error(`gold-api.com sent no usable price for ${metal}.`);
  if (cur !== currency) throw new Error(`gold-api.com priced ${metal} in ${String(cur)}, not ${currency}.`);
  if (typeof updatedAt !== "string" || Number.isNaN(Date.parse(updatedAt))) throw new Error(`gold-api.com didn't say when its ${metal} price is from.`);
  // It quotes in US dollars and converts, saying at what rate: a price from two sources says so.
  const rate = typeof exchangeRate === "number" && Number.isFinite(exchangeRate) && exchangeRate > 0 ? exchangeRate : null;
  // Pounds to pence; rounded to a ten-thousandth of a penny only to drop the float noise of × 100.
  return { metal, currency, pricePerOzt: Math.round(price * 1_000_000) / 10_000, asOf: new Date(updatedAt).toISOString(), stale: false, source: "gold-api.com", fx: currency !== "USD" && rate !== null && rate !== 1 ? { from: "USD", rate } : null };
}

/** gold-api.com: free and keyless for live prices. Its terms ask for no more than one request a second. */
export const GOLD_API: PriceProvider = {
  id: "gold-api",
  label: "gold-api.com (free, no key)",
  site: "https://gold-api.com",
  requiresKey: false,
  async fetchSpot(metals, currency, get, wait) {
    const out: SpotQuote[] = [];
    for (const [i, m] of metals.entries()) {
      // One at a time, a little over a second apart.
      if (i) await wait(1100);
      out.push(parseGoldApi(await get(`https://api.gold-api.com/price/${SYMBOL[m]}/${encodeURIComponent(currency)}`), m, currency));
    }
    return out;
  },
};

export const PROVIDERS: PriceProvider[] = [GOLD_API];
export const providerById = (id: string): PriceProvider | null => PROVIDERS.find((p) => p.id === id) ?? null;

// ── The cache ──────────────────────────────────────────────────────────────

/** The last prices fetched on this device, and the last thing that went wrong. */
export interface SpotCache {
  fetchedAt: string;
  quotes: SpotQuote[];
  /** The last refresh that failed, after `fetchedAt`; null once one works. */
  error: { message: string; at: string } | null;
}

const isQuote = (q: unknown): q is SpotQuote =>
  isObj(q) && typeof q.metal === "string" && typeof q.currency === "string" && typeof q.pricePerOzt === "number" && q.pricePerOzt > 0 && typeof q.asOf === "string" && !Number.isNaN(Date.parse(q.asOf)) && typeof q.stale === "boolean" && typeof q.source === "string" && (q.fx === null || (isObj(q.fx) && typeof q.fx.from === "string" && typeof q.fx.rate === "number"));

/** A saved cache read back; anything that doesn't fit is dropped rather than trusted. */
export function readCache(raw: unknown): SpotCache | null {
  if (!isObj(raw) || typeof raw.fetchedAt !== "string" || !Array.isArray(raw.quotes)) return null;
  const e = raw.error;
  return { fetchedAt: raw.fetchedAt, quotes: raw.quotes.filter(isQuote), error: isObj(e) && typeof e.message === "string" && typeof e.at === "string" ? { message: e.message, at: e.at } : null };
}

/** New prices put over the old: a metal not asked for this time keeps its last price. */
export const withQuotes = (cache: SpotCache | null, quotes: SpotQuote[], at: string): SpotCache => ({
  fetchedAt: at,
  quotes: [...(cache?.quotes ?? []).filter((q) => !quotes.some((n) => n.metal === q.metal && n.currency === q.currency)), ...quotes],
  error: null,
});

/** A provider's price older than this when it's fetched is out of date at the source. */
export const SOURCE_STALE_HOURS = 24;

/**
 * Whether a quote can be shown as current: fetched within `minutes` and fresh at its source, and the
 * provider didn't say otherwise. Anything else is shown with its age and marked out of date.
 */
export function isCurrent(q: SpotQuote, fetchedAt: string, now: Date, minutes: number): boolean {
  const fetched = Date.parse(fetchedAt);
  return !q.stale && now.getTime() - fetched <= minutes * 60_000 && fetched - Date.parse(q.asOf) <= SOURCE_STALE_HOURS * 3_600_000;
}

/** Whether it's time to ask again: nothing yet, a metal with no price, or older than `minutes`. */
export function needsFetch(cache: SpotCache | null, metals: Metal[], now: Date, minutes: number, currency = SPOT_CURRENCY): boolean {
  if (!cache) return metals.length > 0;
  if (metals.some((m) => !cache.quotes.some((q) => q.metal === m && q.currency === currency))) return true;
  return now.getTime() - Date.parse(cache.fetchedAt) > minutes * 60_000;
}

/** "just now", "4 minutes ago", "3 hours ago", "2 days ago". */
export function ageWords(fromISO: string, now: Date): string {
  const s = Math.max(0, Math.round((now.getTime() - Date.parse(fromISO)) / 1000));
  if (s < 60) return "just now";
  const n = (v: number, unit: string) => `${v} ${unit}${v === 1 ? "" : "s"} ago`;
  if (s < 3600) return n(Math.floor(s / 60), "minute");
  if (s < 86_400) return n(Math.floor(s / 3600), "hour");
  return n(Math.floor(s / 86_400), "day");
}

/** Pence per troy ounce for each metal with a price, in a currency. */
export function spotMap(cache: SpotCache | null, currency = SPOT_CURRENCY): Partial<Record<Metal, number>> {
  const out: Partial<Record<Metal, number>> = {};
  for (const q of cache?.quotes ?? []) if (q.currency === currency) out[q.metal] = q.pricePerOzt;
  return out;
}
