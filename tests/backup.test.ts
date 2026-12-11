import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkBackup, gunzip, untar } from "../src/backupCheck";
import { createKey, newCode } from "../src/crypto";
import { newMonthText, addEntry } from "../src/table";

const month = addEntry(newMonthText("2026-11", ""), { date: "2026-11-20", amount: -450, what: "Invented shop", category: "Food", account: "Main", to: null, for: "", note: "", id: "x1" });

async function archive(files: Record<string, string>): Promise<Uint8Array> {
  const dir = mkdtempSync(join(tmpdir(), "ledger-test-"));
  try {
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(join(dir, "Ledger", rel, ".."), { recursive: true });
      writeFileSync(join(dir, "Ledger", rel), text);
    }
    execFileSync("tar", ["-czf", join(dir, "b.tar.gz"), "-C", dir, "Ledger"]);
    return new Uint8Array(readFileSync(join(dir, "b.tar.gz")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a plain backup: read in memory, its entries counted, and said to be plain", async () => {
  const files = untar(await gunzip(await archive({ "Transactions/2026-11.md": month, "Budget.md": "# Budget\n" }) as Uint8Array<ArrayBuffer>));
  assert.deepEqual(files.map((f) => f.name).sort(), ["Ledger/Budget.md", "Ledger/Transactions/2026-11.md"]);
  const r = await checkBackup(files, null);
  assert.deepEqual(r, { notes: 2, opened: 2 - 2, shut: 0, plain: 2, entries: 1, newest: "2026-11-20", sameKey: null });
});
test("an encrypted backup opens with its key, and not with another", async () => {
  const { text: key, codec } = await createKey("correct horse battery", newCode());
  const other = await createKey("another long password", newCode());
  const raw = await archive({ "Key.md": key, "Notes/abc.md": await codec.encode("Transactions/2026-11.md", month) });
  const files = untar(await gunzip(raw as Uint8Array<ArrayBuffer>));
  const r = await checkBackup(files, codec);
  assert.equal(r.opened, 1);
  assert.equal(r.entries, 1);
  assert.equal(r.sameKey, true);
  const w = await checkBackup(files, other.codec);
  assert.equal(w.shut, 1);
  assert.equal(w.sameKey, false);
});
test("long names in a tar archive", () => {
  const long = "Ledger/" + "a".repeat(120) + ".md";
  const block = (name: string, size: number, type: string) => {
    const b = new Uint8Array(512);
    b.set(new TextEncoder().encode(name.slice(0, 100)));
    b.set(new TextEncoder().encode(size.toString(8).padStart(11, "0")), 124);
    b[156] = type.charCodeAt(0);
    return b;
  };
  const pad = (s: string) => { const b = new Uint8Array(Math.ceil(s.length / 512) * 512); b.set(new TextEncoder().encode(s)); return b; };
  const parts = [block("././@LongLink", long.length, "L"), pad(long), block("x", 2, "0"), pad("hi"), new Uint8Array(1024)];
  const all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  assert.deepEqual(untar(all).map((f) => [f.name, new TextDecoder().decode(f.data)]), [[long, "hi"]]);
});

test("the newest backup, by the date in its name", async () => {
  const { newestOf } = await import("../src/backupCheck");
  assert.deepEqual(newestOf(["/b/daily/ledger-2026-12-10.tar.gz", "/b/daily/ledger-2026-12-11.tar.gz", "/b/monthly/ledger-2026-12.tar.gz", "/b/daily/other.txt"]), { path: "/b/daily/ledger-2026-12-11.tar.gz", date: "2026-12-11" });
  assert.deepEqual(newestOf(["/b/monthly/ledger-2026-11.tar.gz"]), { path: "/b/monthly/ledger-2026-11.tar.gz", date: "2026-11-01" });
  assert.equal(newestOf(["/b/x.tar.gz"]), null);
});
