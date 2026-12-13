// A colour for each bank, chosen by you, kept in the Ledger's Banks.md as a table (so it syncs, and is
// encrypted with the rest). Banks aren't notes: they're the `bank` typed on accounts, matched ignoring
// case. The colours are the theme's own, so they read in light and dark. Pure.

export const BANK_COLOURS = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"] as const;
export type BankColour = (typeof BANK_COLOURS)[number];

export const BANKS_NOTE = "Banks.md";
const HEAD = "| Bank | Colour |";
const RULE = "| --- | --- |";
const isHead = (line: string) => /^\|\s*bank\s*\|\s*colou?r\s*\|$/i.test(line.trim());

const cells = (line: string): string[] => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const key = (bank: string) => bank.trim().toLowerCase();

/** Each bank's colour, by its name in lower case. Rows with a colour that isn't one of ours are left out. */
export function readBankColours(text: string): Map<string, BankColour> {
  const out = new Map<string, BankColour>();
  let inTable = false;
  for (const line of text.split("\n")) {
    if (isHead(line)) {
      inTable = true;
      continue;
    }
    if (!inTable) continue;
    if (!line.trim().startsWith("|")) {
      inTable = false;
      continue;
    }
    if (/^\|[\s:|-]+\|$/.test(line.trim())) continue;
    const [bank, colour] = cells(line);
    const c = (colour ?? "").toLowerCase();
    if (bank && (BANK_COLOURS as readonly string[]).includes(c)) out.set(key(bank), c as BankColour);
  }
  return out;
}

/** A bank's colour, or null. */
export const colourOf = (colours: Map<string, BankColour>, bank: string): BankColour | null => (bank.trim() ? colours.get(key(bank)) ?? null : null);

/**
 * The note with a bank's colour set, or taken off (null). Only the table changes: anything written
 * above or below it stays. Banks are kept A to Z, written as typed this time.
 */
export function withBankColour(text: string, bank: string, colour: BankColour | null): string {
  const lines = text.split("\n");
  const start = lines.findIndex(isHead);
  let end = start;
  const rows: { bank: string; colour: BankColour }[] = [];
  if (start >= 0) {
    end = start + 1;
    while (end < lines.length && lines[end].trim().startsWith("|")) end++;
    for (const [k, c] of readBankColours(lines.slice(start, end).join("\n"))) {
      const typed = lines.slice(start + 1, end).map(cells).find((x) => key(x[0] ?? "") === k)?.[0] ?? k;
      rows.push({ bank: typed, colour: c });
    }
  }
  const kept = rows.filter((r) => key(r.bank) !== key(bank));
  if (colour && bank.trim()) kept.push({ bank: bank.trim().replace(/\|/g, "/"), colour });
  kept.sort((a, b) => a.bank.localeCompare(b.bank, undefined, { sensitivity: "base" }));
  const table = [HEAD, RULE, ...kept.map((r) => `| ${r.bank} | ${r.colour} |`)];
  if (start >= 0) return [...lines.slice(0, start), ...table, ...lines.slice(end)].join("\n");
  const base = text.replace(/\n*$/, "");
  return `${base}${base ? "\n\n" : ""}${table.join("\n")}\n`;
}
