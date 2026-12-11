import { test } from "node:test";
import assert from "node:assert/strict";
import { baseName, codeFor, fromPlain, asPlain, isCoded, isMatching, matchingName, readReceipts, writeReceipts } from "../src/receipts";
import { Entry, addEntry, appendEntry, changeEntry, joinNotes, newMonthText, readMonth, sortMonth } from "../src/table";
import { createKey, isSealedFile, openFile, openKey, sealFile } from "../src/crypto";
import { placeMove, readSealed, sealedText, place } from "../src/sealed";

const entry = (x: Partial<Entry> = {}): Entry => ({ date: "2026-12-11", amount: -4520, what: "Corner shop", category: "Food", account: "Everyday", to: null, for: "", note: "", id: "a1", ...x });
const OLD = "# December 2026\n\n| Date | Amount | What | Category | Account | For | Note | ID |\n| --- | ---: | --- | --- | --- | --- | --- | --- |\n| 2026-12-01 | -3.00 | Bus | Transport | Everyday |  |  | b1 |\n";

test("a receipt is named after its entry", () => {
  assert.equal(baseName(entry()), "2026-12-11 Corner shop 45.20");
  assert.equal(baseName(entry({ amount: 123456, what: 'A/B: "best" #1 [x] | y?' })), "2026-12-11 A B best 1 x y 1234.56");
  assert.equal(baseName(entry({ what: "  " })), "2026-12-11 Receipt 45.20");
  assert.ok(baseName(entry({ what: "é🛒".repeat(80) })).length < 150);
  const taken = new Set(["2026-12-11 Corner shop 45.20.jpg"]);
  assert.equal(matchingName(entry(), "jpg", (n) => taken.has(n)), "2026-12-11 Corner shop 45.20 (2).jpg");
  assert.equal(matchingName(entry(), "pdf", (n) => taken.has(n)), "2026-12-11 Corner shop 45.20.pdf");
});
test("a file keeps its name while it still matches, numbered or not", () => {
  for (const n of ["2026-12-11 Corner shop 45.20.jpg", "2026-12-11 corner shop 45.20 (3).pdf"]) assert.ok(isMatching(entry(), n), n);
  for (const n of ["2026-12-10 Corner shop 45.20.jpg", "2026-12-11 Corner shop 45.2.jpg", "2026-12-11 Corner shop 45.20 (old).jpg", "IMG_1.jpg"]) assert.ok(!isMatching(entry(), n), n);
});
test("codes say nothing and are told apart from names", () => {
  const c = codeFor("jpg");
  assert.ok(isCoded(c) && c !== codeFor("jpg"));
  assert.equal(fromPlain(asPlain(c)), c);
  assert.equal(fromPlain("plain-sailing.jpg"), null);
  assert.ok(!isCoded(`${baseName(entry())}.jpg`));
});
test("the cell: several files, aliases and folders", () => {
  assert.deepEqual(readReceipts("[[a b.jpg]] [[Ledger/Receipts/c.pdf|see]], [[a b.jpg]]"), ["a b.jpg", "c.pdf"]);
  assert.deepEqual(readReceipts(writeReceipts(["a.jpg", "b.pdf"])), ["a.jpg", "b.pdf"]);
  assert.deepEqual(readReceipts("kept in the drawer"), []);
});
test("a month from before receipts gets the column only when it's needed, and its rows stay as they were", () => {
  assert.equal(addEntry(OLD, entry()).split("\n")[2], OLD.split("\n")[2]);
  for (const add of [addEntry, appendEntry]) {
    const t = add(OLD, entry({ receipts: ["x.jpg"] }));
    assert.ok(t.includes("| ID | Receipt |") && t.includes("| Bus | Transport | Everyday |  |  | b1 |\n"));
    const { rows, problems } = readMonth("m", t);
    assert.deepEqual([rows.map((r) => r.receipts), problems], [[undefined, ["x.jpg"]], []]);
  }
  const bus = readMonth("m", OLD).rows[0];
  const t = changeEntry(OLD, bus, { ...bus, receipts: ["y.pdf"] });
  assert.deepEqual(readMonth("m", t).rows[0].receipts, ["y.pdf"]);
  // Two devices doing it at once write the same heading.
  assert.equal(t.split("\n")[2], addEntry(OLD, entry({ receipts: ["x.jpg"] })).split("\n")[2]);
});
test("new months have the column; joining two copies keeps the receipts", () => {
  const a = addEntry(newMonthText("2026-12", ""), entry({ receipts: ["x.jpg"] }));
  assert.deepEqual(readMonth("m", a).rows[0].receipts, ["x.jpg"]);
  const both = joinNotes("Transactions/2026-12.md", OLD, a)!;
  assert.deepEqual(readMonth("m", sortMonth(both)).rows.map((r) => [r.id, r.receipts]), [["b1", undefined], ["a1", ["x.jpg"]]]);
});
test("an encrypted file opens only with the key, and not once it's altered", async () => {
  const { text, codec } = await createKey("correct horse battery", "0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV");
  const other = (await createKey("another long phrase", "0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV")).codec;
  for (const size of [0, 1, 16383, 16384, 300000]) {
    const data = new Uint8Array(size).map((_, i) => (i * 7) % 256);
    // Ends in what the padding is made of.
    if (size > 2) data.set([0x80, 0], size - 2);
    const sealed = await sealFile(codec.public, data.buffer, "abc.jpg");
    assert.ok(isSealedFile(sealed) && !isSealedFile(data.buffer));
    const back = await openFile((await openKey(text, "correct horse battery", "password"))!, sealed);
    assert.equal(back?.as, "abc.jpg");
    assert.deepEqual(new Uint8Array(back!.data), data);
    assert.equal(await openFile(other, sealed), null);
    for (const at of [60, sealed.byteLength - 1]) {
      const bad = sealed.slice(0);
      new Uint8Array(bad)[at] ^= 1;
      assert.equal(await openFile(codec, bad), null);
    }
    assert.equal(await openFile(codec, sealed.slice(0, sealed.byteLength / 2)), null);
  }
});
test("an entry added while locked brings its receipts, and older versions leave it waiting", () => {
  const code = codeFor("jpg");
  const s = { date: "2026-12-11", amount: -450, what: "Café", joint: false, note: "", id: "s1", receipts: [code] };
  const back = readSealed(sealedText(s))!;
  assert.deepEqual(back, s);
  assert.deepEqual(place(back, [], "Everyday").receipts, [code]);
  // 1.1 to 1.3 look for an amount here, or inside `move`.
  const raw = JSON.parse(sealedText(s)) as { amount?: number };
  assert.equal(raw.amount, undefined);
  const m = { ...s, move: { from: "every", to: "save" } };
  assert.deepEqual(readSealed(sealedText(m)), m);
  assert.equal((JSON.parse(sealedText(m)) as { move: { amount?: number } }).move.amount, undefined);
  assert.equal(placeMove(readSealed(sealedText(m))!, []).entry, null);
  // Only names we give: nothing that points somewhere else.
  assert.equal(readSealed(sealedText({ ...s, receipts: ["../../x.jpg"] }))?.receipts, undefined);
});
