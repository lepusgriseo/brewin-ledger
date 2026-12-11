// Testing a backup without changing anything: the archive is read in memory, each note opened with the
// key that's open now, and what it holds counted. Nothing is written anywhere. Pure.

import { Codec, isEncrypted, readKeyNote } from "./crypto";
import { readMonth } from "./table";

export interface TarFile {
  name: string;
  data: Uint8Array;
}

/** The files in a tar archive (ustar, as GNU tar writes it). Folders and links are left out. */
export function untar(b: Uint8Array): TarFile[] {
  const out: TarFile[] = [];
  const text = (from: number, len: number) => new TextDecoder().decode(b.subarray(from, from + len)).replace(/\0[\s\S]*$/, "");
  let longName: string | null = null;
  for (let at = 0; at + 512 <= b.length; ) {
    if (b.subarray(at, at + 512).every((x) => x === 0)) break;
    const size = parseInt(text(at + 124, 12).trim() || "0", 8);
    const type = String.fromCharCode(b[at + 156] || 48);
    const prefix = text(at + 345, 155);
    const name = longName ?? (prefix ? `${prefix}/${text(at, 100)}` : text(at, 100));
    const data = b.subarray(at + 512, at + 512 + size);
    longName = null;
    if (type === "L") longName = new TextDecoder().decode(data).replace(/\0[\s\S]*$/, "");
    else if (type === "0" || type === "7") out.push({ name, data });
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

/** The newest backup among these paths, by the date in its name (ledger-2026-12-11.tar.gz, or a month). */
export function newestOf(paths: string[]): { path: string; date: string } | null {
  const found = paths.flatMap((p) => {
    const m = /(?:^|[\\/])ledger-(\d{4}-\d{2}(?:-\d{2})?)\.tar\.gz$/.exec(p);
    return m ? [{ path: p, date: m[1].length === 7 ? `${m[1]}-01` : m[1] }] : [];
  });
  return found.sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}

export async function gunzip(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export interface BackupReport {
  notes: number;
  /** Opened with the key that's open now. */
  opened: number;
  /** Encrypted, but not with this key. */
  shut: number;
  /** Plain text in the backup. */
  plain: number;
  entries: number;
  newest: string | null;
  /** Whether its Key.md is the key that's open now; null when it has none. */
  sameKey: boolean | null;
}

/** What a backup holds, read with `codec` (null when the Ledger isn't encrypted). */
export async function checkBackup(files: TarFile[], codec: Pick<Codec, "public" | "decode"> | null): Promise<BackupReport> {
  const r: BackupReport = { notes: 0, opened: 0, shut: 0, plain: 0, entries: 0, newest: null, sameKey: null };
  const take = (path: string, text: string) => {
    if (!path.startsWith("Transactions/")) return;
    for (const row of readMonth(path, text).rows) {
      r.entries++;
      if (!r.newest || row.date > r.newest) r.newest = row.date;
    }
  };
  for (const f of files.filter((x) => x.name.endsWith(".md"))) {
    const text = new TextDecoder().decode(f.data);
    const rel = f.name.split("/").slice(1).join("/");
    if (rel === "Key.md") {
      r.sameKey = !!codec && readKeyNote(text)?.public === codec.public;
      continue;
    }
    if (rel === "Added while locked.md") continue;
    r.notes++;
    if (!isEncrypted(text)) {
      r.plain++;
      take(rel, text);
      continue;
    }
    const d = codec ? await codec.decode(text) : null;
    if (!d || d.path === null) {
      r.shut++;
      continue;
    }
    r.opened++;
    for (const part of d.parts) take(d.path, part);
  }
  return r;
}
