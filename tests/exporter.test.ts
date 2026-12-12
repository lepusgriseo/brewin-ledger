import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cell, crc32, toCsv, zip } from "../src/exporter";
import { row } from "./helpers";

test("export: CSV cells safe for spreadsheets, receipts named, a zip other tools open", () => {
  assert.equal(cell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(cell('Tea, "best"'), '"Tea, ""best"""');
  const csv = toCsv([row("2026-12-02", -1250, { what: "Tea", receipts: ["abc.jpg"] }), row("2026-12-01", 5000, { category: "Pay" })], (n) => `x-${n}`);
  const lines = csv.slice(1).trim().split("\r\n");
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^2026-12-01,50\.00,/);
  assert.match(lines[2], /^2026-12-02,-12\.50,Tea,.*receipts\/x-abc\.jpg$/);
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const dir = mkdtempSync(join(tmpdir(), "ledger-zip-"));
  writeFileSync(join(dir, "t.zip"), zip([{ name: "entries.csv", data: new TextEncoder().encode(csv) }, { name: "receipts/£ one.pdf", data: new Uint8Array([1, 2, 3]) }]));
  execFileSync("python3", ["-I", "-c", "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])", join(dir, "t.zip"), join(dir, "out")]);
  assert.equal(readFileSync(join(dir, "out", "entries.csv"), "utf8"), csv);
  assert.deepEqual([...readFileSync(join(dir, "out", "receipts", "£ one.pdf"))], [1, 2, 3]);
});
