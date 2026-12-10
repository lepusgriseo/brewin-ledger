// Dates as the notes write them (YYYY-MM-DD, months YYYY-MM). Arithmetic is on UTC midnights, so a
// clock change never moves a day. Pure.

const pad = (n: number): string => String(n).padStart(2, "0");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const utc = (iso: string): Date => new Date(`${iso.slice(0, 10)}T00:00:00Z`);
const isoUTC = (d: Date): string => d.toISOString().slice(0, 10);

/** Today on this device's clock. */
export function todayISO(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A real calendar date written YYYY-MM-DD: 2026-02-30 isn't one. */
export function isISO(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = utc(s);
  return !Number.isNaN(d.getTime()) && isoUTC(d) === s;
}
export const isMonth = (s: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

export function addDays(iso: string, n: number): string {
  const d = utc(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return isoUTC(d);
}
export const daysBetween = (a: string, b: string): number => Math.round((utc(b).getTime() - utc(a).getTime()) / 86400000);
/** 0 is Sunday. */
export const weekday = (iso: string): number => utc(iso).getUTCDay();

export const monthOf = (iso: string): string => iso.slice(0, 7);
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${pad((((i % 12) + 12) % 12) + 1)}`;
}
export const monthsBetween = (a: string, b: string): number => {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
};
export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export const monthStart = (month: string): string => `${month}-01`;
export const monthEnd = (month: string): string => `${month}-${pad(daysInMonth(month))}`;
/** The day in a month, or the month's last day when it has no such day (31 in February). */
export const dayIn = (month: string, day: number): string => `${month}-${pad(Math.min(day, daysInMonth(month)))}`;

/** The Monday of a date's week. */
export const weekStart = (iso: string): string => addDays(iso, -((weekday(iso) + 6) % 7));

/** "December 2026" */
export const monthName = (month: string): string => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
/** "Dec", or "Jan 27" for a January or when the year is wanted. */
export const monthShort = (month: string, year = false): string => MONTHS[Number(month.slice(5, 7)) - 1].slice(0, 3) + (year ? ` ${month.slice(2, 4)}` : "");

/** "10 Dec", with the year when it isn't this one. */
export function niceDate(iso: string, today = todayISO()): string {
  const base = `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)}`;
  return iso.slice(0, 4) === today.slice(0, 4) ? base : `${base} ${iso.slice(0, 4)}`;
}
/** "Today", "Yesterday", "Tue 8 Dec". */
export function dayLabel(iso: string, today = todayISO()): string {
  const d = daysBetween(iso, today);
  if (d === 0) return "Today";
  if (d === 1) return "Yesterday";
  if (d === -1) return "Tomorrow";
  return `${DAYS[weekday(iso)]} ${niceDate(iso, today)}`;
}
