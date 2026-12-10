// Money as whole pence, so sums never drift by a rounding error. Pure.

/** What someone typed or a note holds, as pence; null when it isn't an amount of money. */
export function toPence(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) : null;
  if (typeof v !== "string") return null;
  let s = v.trim().replace(/[−–]/g, "-");
  if (!s) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(s)) {
    sign = -1;
    s = s.slice(1, -1);
  }
  // Signs and a currency symbol may come in either order: -£5, £-5, +5.
  s = s.replace(/[\s£$€]/g, "");
  const m = /^([+-]?)(\d{1,3}(?:,\d{3})+|\d*)(?:\.(\d{0,2}))?$/.exec(s);
  if (!m || (!m[2] && !m[3])) return null;
  if (m[1] === "-") sign = -sign;
  const pence = Number(m[2].replace(/,/g, "") || "0") * 100 + Number((m[3] ?? "").padEnd(2, "0") || "0");
  return pence === 0 ? 0 : sign * pence;
}

const grouped = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ",");

/** "£1,234.56"; a minus sign in front when negative. */
export function money(pence: number, cur = "£"): string {
  const p = Math.abs(Math.round(pence));
  return `${pence < 0 && p ? "−" : ""}${cur}${grouped(Math.floor(p / 100))}.${String(p % 100).padStart(2, "0")}`;
}
/** "£1,235", for figures where pence are noise. */
export function pounds(pence: number, cur = "£"): string {
  const p = Math.round(Math.abs(pence) / 100);
  return `${pence < 0 && p ? "−" : ""}${cur}${grouped(p)}`;
}
/** "-1234.56", as a table or property holds it. */
export function plainMoney(pence: number): string {
  const p = Math.abs(Math.round(pence));
  return `${pence < 0 && p ? "-" : ""}${Math.floor(p / 100)}.${String(p % 100).padStart(2, "0")}`;
}
/** For a number property: 1234.56. */
export const asNumber = (pence: number): number => Math.round(pence) / 100;
