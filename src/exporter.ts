// Export: entries in a range of dates as CSV, and their receipts as files, together in one .zip.
// The copy isn't encrypted, whatever the Ledger is. Pure.

import { plainMoney } from "./money";
import { Row } from "./table";

/** A spreadsheet treats a cell starting with = + - @ as a formula; text like that is kept as text. */
export const cell = (v: string): string => {
  const t = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
export const HEADER = ["Date", "Amount", "What", "Category", "Account", "To", "For", "Note", "ID", "Receipts"];

/** One line per entry, oldest first. `names` gives each receipt the file name it has in the export. */
export function toCsv(rows: Row[], names: (receipt: string) => string = (n) => n): string {
  const lines = [HEADER.join(",")];
  for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.line - b.line)) {
    lines.push([r.date, plainMoney(r.amount), cell(r.what), cell(r.category), cell(r.account), cell(r.to ?? ""), cell(r.for), cell(r.note), cell(r.id), cell((r.receipts ?? []).map((n) => `receipts/${names(n)}`).join("; "))].join(","));
  }
  // With a BOM, so a spreadsheet reads £ and accents right.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

// ── A plain .zip, stored without compression: receipts are compressed already ─

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipFile {
  name: string;
  data: Uint8Array;
}
/** `when` is the time stamped on every file. */
export function zip(files: ZipFile[], when = new Date()): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | Math.floor(when.getSeconds() / 2);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const head = new Uint8Array(30 + name.length);
    const v = new DataView(head.buffer);
    v.setUint32(0, 0x04034b50, true);
    v.setUint16(4, 20, true);
    v.setUint16(6, 0x0800, true); // names in UTF-8
    v.setUint16(8, 0, true);
    v.setUint16(10, time, true);
    v.setUint16(12, date, true);
    v.setUint32(14, crc, true);
    v.setUint32(18, f.data.length, true);
    v.setUint32(22, f.data.length, true);
    v.setUint16(26, name.length, true);
    head.set(name, 30);
    const dir = new Uint8Array(46 + name.length);
    const w = new DataView(dir.buffer);
    w.setUint32(0, 0x02014b50, true);
    w.setUint16(4, 20, true);
    w.setUint16(6, 20, true);
    w.setUint16(8, 0x0800, true);
    w.setUint16(12, time, true);
    w.setUint16(14, date, true);
    w.setUint32(16, crc, true);
    w.setUint32(20, f.data.length, true);
    w.setUint32(24, f.data.length, true);
    w.setUint16(28, name.length, true);
    w.setUint32(42, offset, true);
    dir.set(name, 46);
    parts.push(head, f.data);
    central.push(dir);
    offset += head.length + f.data.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, size, true);
  e.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
