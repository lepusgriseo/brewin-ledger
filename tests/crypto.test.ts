import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { MARK, ROUNDS, codeEnds, createKey, isDamaged, isEncrypted, newCode, openKey, passwordProblem, readKeyNote, relock, seal, toBytes } from "../src/crypto";
import { appendEntry, joinNotes, newMonthText, addEntry, sortMonth, readMonth, Entry } from "../src/table";
import { isToSort, place, readSealed, withoutSort } from "../src/sealed";

const PASS = "correct horse battery";
const CODE = "0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV";
const { text: KEY, codec } = await createKey(PASS, CODE);
const REL = "Transactions/2026-12.md";
const entry = (id: string, date = "2026-12-05", what = "Bakery"): Entry => ({ date, amount: -420, what, category: "Food", account: "Everyday", to: null, for: "", note: "", id });
const month = (...e: Entry[]) => e.reduce(addEntry, newMonthText("2026-12", "Finances"));

test("a note comes back exactly, and says nothing in between", async () => {
  for (const t of [month(entry("a"), entry("b")), "", "\n\n", "no end", "é 🚲 → £", "x".repeat(63) + "\n" + "y".repeat(64) + "\n" + "z".repeat(500), "\u0080\u0000"]) {
    const raw = await codec.encode(REL, t);
    assert.ok(isEncrypted(raw));
    assert.deepEqual(await codec.decode(raw), { path: REL, parts: [t] });
  }
  const raw = await codec.encode(REL, month(entry("a")));
  for (const word of ["Bakery", "Everyday", "4.20", "2026-12", "Food", "Transactions", "ledger-month"]) assert.ok(!raw.includes(word), word);
  assert.ok(!/2026|trans/i.test(await codec.nameFor(REL)));
});

test("the same line always encrypts the same way, and differently in another note", async () => {
  const t = month(entry("a"));
  assert.equal(await codec.encode(REL, t), await codec.encode(REL, t));
  const a = (await codec.encode(REL, "one line")).split("\n"), b = (await codec.encode("Budget.md", "one line")).split("\n");
  assert.notEqual(a[2], b[2]);
});

test("length gives away only a rough size", async () => {
  const size = async (s: string) => (await codec.encode(REL, s)).split("\n")[2].length;
  assert.equal(await size(""), await size("x".repeat(63)));
});

test("the password, the code, and nothing else, open it", async () => {
  const raw = await codec.encode(REL, "secret");
  for (const [secret, way] of [[PASS, "password"], [` ${PASS} `, "password"], [CODE, "recovery"], [CODE.toLowerCase().replace(/-/g, " ").replace("0", "o").replace("1", "l"), "recovery"]] as const) {
    const c = await openKey(KEY, secret, way);
    assert.deepEqual((await c!.decode(raw)).parts, ["secret"]);
  }
  for (const [secret, way] of [[PASS + "x", "password"], ["", "password"], [PASS, "recovery"], [CODE, "password"], [PASS.toUpperCase(), "password"]] as const) assert.equal(await openKey(KEY, secret, way), null);
  assert.ok(!KEY.includes(PASS) && !KEY.includes("0123-4567"));
  assert.ok(ROUNDS >= 600000);
});

test("changing the password or code keeps the notes, and stops the old one", async () => {
  const raw = await codec.encode(REL, "secret");
  const next = (await relock(KEY, PASS, "password", { way: "password", secret: "a whole new phrase" }))!;
  assert.equal(await openKey(next, PASS, "password"), null);
  assert.deepEqual((await (await openKey(next, "a whole new phrase", "password"))!.decode(raw)).parts, ["secret"]);
  assert.ok(await openKey(next, CODE, "recovery"));
  const after = (await relock(next, CODE, "recovery", { way: "recovery", secret: "ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ" }))!;
  assert.equal(await openKey(after, CODE, "recovery"), null);
  assert.ok(await openKey(after, "a whole new phrase", "password"));
  assert.equal(await relock(KEY, "wrong", "password", { way: "password", secret: "x" }), null);
});

test("a damaged way in leaves the other, and a swapped public key opens no entries", async () => {
  const lines = KEY.split("\n");
  assert.ok(await openKey(lines.map((l) => (l.startsWith("password ") ? l.slice(0, 40) : l)).join("\n"), CODE, "recovery"));
  const other = readKeyNote((await createKey(PASS, CODE)).text)!.public;
  const swapped = (await openKey(lines.map((l) => (l.startsWith("public ") ? `public ${other}` : l)).join("\n"), PASS, "password"))!;
  assert.equal(await swapped.unseal(await seal(other, "x")), null);
  assert.equal(readKeyNote("nothing here"), null);
});

test("an altered line is kept and marked, and the others still read", async () => {
  const t = month(entry("a"), entry("b", "2026-12-06"), entry("c", "2026-12-07"));
  const lines = (await codec.encode(REL, t)).split("\n");
  const at = 2 + t.split("\n").findIndex((l) => l.includes("| b |"));
  const was = lines[at];
  lines[at] = (was[20] === "A" ? "B" : "A") + was.slice(1);
  const d = await codec.decode(lines.join("\n"));
  const r = readMonth(REL, d.parts[0]);
  assert.deepEqual(r.rows.map((x) => x.id), ["a", "c"]);
  assert.equal(r.problems.length, 1);
  assert.ok(isDamaged(r.problems[0].raw));
  // Written back untouched, so a backup or Sync's history can still put it right.
  assert.equal(await codec.encode(REL, d.parts[0]), lines.join("\n"));
  // A line moved in from another note doesn't pass for one of this note's.
  const moved = (await codec.encode("Transactions/2026-11.md", entry("z").id)).split("\n")[2];
  assert.ok(isDamaged((await codec.decode([MARK, lines[1], moved].join("\n"))).parts[0]));
});

test("entries added while locked open only with the key", async () => {
  const e = { date: "2026-12-05", amount: -420, what: "Bakery", joint: false, note: "", id: "q" };
  const line = await seal(codec.public, JSON.stringify(e));
  assert.ok(!line.includes(" ") && toBytes(line));
  assert.notEqual(line, await seal(codec.public, JSON.stringify(e)));
  assert.deepEqual(readSealed(await codec.unseal(line)), e);
  assert.equal(await codec.unseal(line.slice(0, -4) + "AAAA"), null);
  assert.equal(await codec.unseal("AAAA"), null);
  assert.equal(await (await createKey(PASS, CODE)).codec.unseal(line), null);
  for (const bad of [null, "", "{", "{}", JSON.stringify({ ...e, amount: 1.5 }), JSON.stringify({ ...e, date: "soon" }), JSON.stringify({ ...e, id: "" })]) assert.equal(readSealed(bad), null);
});

test("where a locked entry goes", () => {
  const s = { date: "2026-12-05", amount: -420, what: "bakery", joint: false, note: "", id: "q" };
  const p = { what: "Bakery", category: "Food / Café", account: "Credit card", to: null, joint: false, income: false, uses: 2, last: "2026-12-01" };
  assert.deepEqual(place(s, [p], "Everyday"), { date: s.date, amount: -420, what: "Bakery", category: "Food / Café", account: "Credit card", to: null, for: "", note: "", id: "q" });
  const unknown = place({ ...s, what: "New place", note: "lunch" }, [p], "Everyday");
  assert.deepEqual([unknown.account, unknown.category, unknown.note, isToSort(unknown.note), withoutSort(unknown.note)], ["Everyday", "", "to sort: lunch", true, "lunch"]);
  // Usually for joint, but not marked so this time: worth a look.
  assert.ok(isToSort(place(s, [{ ...p, joint: true }], "Everyday").note));
  assert.ok(isToSort(place({ ...s, amount: 420 }, [p], "Everyday").note));
  assert.ok(!isToSort("to sort out later"));
});

test("two copies of a month become one, with nothing lost or doubled", async () => {
  const a = month(entry("a"), entry("bill-phone-2026-12-19", "2026-12-19", "Phone")), b = month(entry("b"), entry("bill-phone-2026-12-19", "2026-12-19", "Phone"));
  assert.deepEqual(readMonth(REL, joinNotes(REL, a, b)!).rows.map((r) => r.id), ["a", "b", "bill-phone-2026-12-19"]);
  assert.equal(joinNotes(REL, a, a), a);
  const edited = joinNotes(REL, a, month({ ...entry("a"), amount: -500 }))!;
  assert.equal(readMonth(REL, edited).rows.filter((r) => r.id === "a").length, 2);
  assert.equal(joinNotes("Accounts/X.md", "one", "two"), null);
  // Sync putting both devices' first copy of a month in one file.
  const d = await codec.decode((await codec.encode(REL, a)) + (await codec.encode(REL, b)));
  assert.deepEqual(d, { path: REL, parts: [a, b] });
});

test("a new entry goes on the end when encrypted, and back in date order when it isn't", async () => {
  const t = month(entry("a", "2026-12-05"), entry("b", "2026-12-20"));
  const more = appendEntry(appendEntry(t, entry("c", "2026-12-01")), entry("d", "2026-12-05"));
  // Only added to: what was there before is untouched, to the byte.
  assert.ok((await codec.encode(REL, more)).startsWith(await codec.encode(REL, t)));
  assert.deepEqual(readMonth(REL, sortMonth(more)).rows.map((r) => r.id), ["c", "a", "d", "b"]);
  assert.equal(sortMonth(t), t);
});

test("passwords and codes", () => {
  assert.ok(passwordProblem("short"));
  assert.ok(passwordProblem("aaaaaaaaaaaaaaaa"));
  assert.equal(passwordProblem(PASS), null);
  const c = newCode();
  assert.match(c, /^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.notEqual(c, newCode());
  assert.ok(codeEnds(c, c.slice(-9).toLowerCase()) && codeEnds(c, c) && !codeEnds(c, c.slice(-4)) && !codeEnds(c, "0000-0000-1"));
});

// Made once and checked against a separate implementation. If this fails, the format has changed and
// notes already encrypted can't be read: add a new version beside it instead.
test("a ledger encrypted by version 1.1 still opens", async () => {
  const k = JSON.parse(readFileSync(new URL("./known.json", import.meta.url), "utf8")) as Record<"pass" | "code" | "key" | "rel" | "note" | "raw" | "name" | "entry" | "sealed", string>;
  for (const [secret, way] of [[k.pass, "password"], [k.code, "recovery"]] as const) {
    const c = (await openKey(k.key, secret, way))!;
    assert.deepEqual(await c.decode(k.raw), { path: k.rel, parts: [k.note] });
    assert.equal(await c.encode(k.rel, k.note), k.raw);
    assert.equal(await c.nameFor(k.rel), k.name);
    assert.equal(await c.unseal(k.sealed), k.entry);
  }
});
