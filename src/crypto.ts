// Encryption for the Ledger's notes, using only the browser's own Web Crypto. Pure: text in, text out.
//
// One random master key encrypts everything. The key note holds it twice, locked by the password and
// by the recovery code, so changing either never rewrites the notes. Notes are encrypted a line at a
// time, because Obsidian Sync merges Markdown by its text: entries added on two devices stay separate
// lines and both survive, where a single encrypted block would be scrambled. The nonce is worked out
// from the note and the line, so a line always encrypts the same way: two devices posting the same
// bill write the same line, and undo puts a note back exactly. It shows only that two lines of one
// note are equal, which entries never are, since each has its own ID.

type Bytes = Uint8Array<ArrayBuffer>;

export const ROUNDS = 600000;
export const MIN_PASSWORD = 12;
const PAD = 64;
const SEALED_PAD = 256;

/** First line of every encrypted note. */
export const MARK = "Encrypted by Brewin Ledger (1). Open the Ledger to read it: changing anything here breaks it.";
const KEY_MARK = "brewin-ledger-key 1";
const DAMAGED = "| ⚠ damaged ";
/** Stands for a note that doesn't end in a line break. */
const NO_END = "\0end";

export const isEncrypted = (text: string): boolean => text.startsWith(MARK);
export const isDamaged = (line: string): boolean => line.startsWith(DAMAGED);

// ── Bytes ───────────────────────────────────────────────────────────────────

const utf8 = (s: string): Bytes => new TextEncoder().encode(s) as Bytes;
const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));
function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
export function toText(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function toBytes(s: string): Bytes | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try {
    const raw = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}
/** Filled out to a multiple of `size`, so a line's length says little about what it holds. */
function pad(b: Uint8Array, size: number): Bytes {
  const out = new Uint8Array((Math.floor(b.length / size) + 1) * size);
  out.set(b);
  out[b.length] = 0x80;
  return out;
}
function unpadBytes(b: Bytes): Bytes | null {
  let i = b.length - 1;
  while (i >= 0 && b[i] === 0) i--;
  return i < 0 || b[i] !== 0x80 ? null : b.slice(0, i);
}
function unpad(b: Bytes): string | null {
  const whole = unpadBytes(b);
  try {
    return whole && new TextDecoder("utf-8", { fatal: true }).decode(whole);
  } catch {
    return null;
  }
}

async function lock(key: CryptoKey, nonce: Bytes, data: Bytes, aad: string): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: utf8(aad) }, key, data));
}
/** Null when the key is wrong or anything has been altered. */
async function unlock(key: CryptoKey, nonce: Bytes, data: Bytes, aad: string): Promise<Bytes | null> {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce, additionalData: utf8(aad) }, key, data));
  } catch {
    return null;
  }
}
/** Encrypted under a fresh random nonce, kept in front. */
async function box(key: CryptoKey, data: Bytes, aad: string): Promise<string> {
  const nonce = random(12);
  return toText(join(nonce, await lock(key, nonce, data, aad)));
}
async function unbox(key: CryptoKey, text: string, aad: string): Promise<Bytes | null> {
  const b = toBytes(text);
  return b && b.length > 28 ? unlock(key, b.slice(0, 12), b.slice(12), aad) : null;
}

// ── The key note ────────────────────────────────────────────────────────────

export type Way = "password" | "recovery";
interface Lock {
  rounds: number;
  salt: Bytes;
  box: string;
}
/** What the key note says. Nothing in it is secret without the password or the recovery code. */
export interface KeyNote {
  password: Lock | null;
  recovery: Lock | null;
  /** Anyone can encrypt an entry to this; only the master key opens one. */
  public: string;
  private: string;
}

/** Reads the key note a line at a time, so damage to one way in leaves the other. */
export function readKeyNote(text: string): KeyNote | null {
  const lines = text.split("\n").map((l) => l.trim());
  if (!lines.includes(KEY_MARK)) return null;
  const find = (name: string) => lines.find((l) => l.startsWith(name + " "))?.split(/\s+/).slice(1) ?? [];
  const way = (name: Way): Lock | null => {
    const [rounds, salt, b] = find(name);
    const s = toBytes(salt ?? "");
    return Number(rounds) > 0 && s && b ? { rounds: Number(rounds), salt: s, box: b } : null;
  };
  const note = { password: way("password"), recovery: way("recovery"), public: find("public")[0] ?? "", private: find("private")[0] ?? "" };
  return (note.password || note.recovery) && note.public && note.private ? note : null;
}

/** The same password however a keyboard composes it, and without a space a phone adds at the end. */
const tidy = (secret: string, way: Way): string =>
  way === "password" ? secret.normalize("NFKC").trim() : secret.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1").replace(/[^0-9A-Z]/g, "");

export function passwordProblem(p: string): string | null {
  const t = tidy(p, "password");
  if (t.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters. A few random words work well.`;
  if (new Set(t.toLowerCase()).size < 6) return "That repeats too much to be safe. A few random words work well.";
  return null;
}

async function secretKey(secret: string, way: Way, salt: Bytes, rounds: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", utf8(tidy(secret, way)), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function lockLine(master: Bytes, secret: string, way: Way): Promise<string> {
  const salt = random(16);
  return `${way} ${ROUNDS} ${toText(salt)} ${await box(await secretKey(secret, way, salt, ROUNDS), master, `brewin-ledger ${way}`)}`;
}
async function openMaster(note: KeyNote, secret: string, way: Way): Promise<Bytes | null> {
  const l = note[way];
  return l ? unbox(await secretKey(secret, way, l.salt, l.rounds), l.box, `brewin-ledger ${way}`) : null;
}

const CODE_LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** 28 letters and digits (140 random bits) in fours, without the ones easily misread. */
export function newCode(): string {
  const s = Array.from(random(28), (b) => CODE_LETTERS[b % 32]).join("");
  return s.match(/.{4}/g)!.join("-");
}
/** Whether these are the code's last two groups, however they were typed. */
export const codeEnds = (code: string, typed: string): boolean => tidy(code, "recovery").slice(-8) === tidy(typed, "recovery").slice(-8) && tidy(typed, "recovery").length >= 8;

/** A new master key, and the note that holds it. */
export async function createKey(password: string, code: string): Promise<{ text: string; codec: Codec }> {
  const master = random(32);
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pub = toText(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
  const priv = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const text = [
    "The key to an encrypted Brewin Ledger. It's locked by your password, so it's safe to sync and back up. Without this note nothing in the Ledger can be read, even with the password: don't edit, move or delete it.",
    "",
    KEY_MARK,
    await lockLine(master, password, "password"),
    await lockLine(master, code, "recovery"),
    `public ${pub}`,
    `private ${await box(await subkey(master, "private"), priv, pub)}`,
    "",
  ].join("\n");
  const codec = await openKey(text, password, "password");
  if (!codec) throw new Error("The new key didn't open. Nothing has been changed.");
  return { text, codec };
}

/** Opens the key note. Null: that isn't the password (or code). */
export async function openKey(text: string, secret: string, way: Way): Promise<Codec | null> {
  const note = readKeyNote(text);
  const master = note && (await openMaster(note, secret, way));
  return note && master ? codecOf(note, master) : null;
}
/** The key note with a new password or recovery code. Null: the secret given doesn't open it. */
export async function relock(text: string, secret: string, way: Way, next: { way: Way; secret: string }): Promise<string | null> {
  const note = readKeyNote(text);
  const master = note && (await openMaster(note, secret, way));
  if (!master) return null;
  const line = await lockLine(master, next.secret, next.way);
  const lines = text.split("\n").filter((l) => !l.trim().startsWith(next.way + " "));
  lines.splice(lines.findIndex((l) => l.trim() === KEY_MARK) + 1, 0, line);
  return lines.join("\n");
}

// ── Lines ───────────────────────────────────────────────────────────────────

async function subkey(master: Bytes, use: string, hmac = false): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", master, "HKDF", false, ["deriveKey"]);
  const how = { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: utf8(`brewin-ledger 1 ${use}`) };
  return hmac
    ? crypto.subtle.deriveKey(how, base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"])
    : crypto.subtle.deriveKey(how, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export interface Decoded {
  /** The note's path inside the Ledger folder; null when that line can't be opened. */
  path: string | null;
  /** Usually one. More when Sync joined two copies of a note that both devices had just made. */
  parts: string[];
}

/** An opened key: turns notes to and from their encrypted form. Its keys can't be read back out. */
export interface Codec {
  readonly public: string;
  encode(path: string, text: string): Promise<string>;
  decode(raw: string): Promise<Decoded>;
  /** The file name a note is kept under, which says nothing about it. */
  nameFor(path: string): Promise<string>;
  /** Opens an entry added while locked. */
  unseal(line: string): Promise<string | null>;
}

async function codecOf(note: KeyNote, master: Bytes): Promise<Codec> {
  const [lines, nonces, names, privates] = await Promise.all([subkey(master, "lines"), subkey(master, "nonces", true), subkey(master, "names", true), subkey(master, "private")]);
  // Tied to the public key it was made with: if that has been swapped for another, this won't open.
  const priv = await unbox(privates, note.private, note.public);
  const own = priv && (await crypto.subtle.importKey("pkcs8", priv, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]));
  const hmac = async (key: CryptoKey, s: string) => new Uint8Array(await crypto.subtle.sign("HMAC", key, utf8(s)));

  const encLine = async (about: string, line: string): Promise<string> => {
    const nonce = (await hmac(nonces, `${about}\0${line}`)).slice(0, 12);
    return toText(join(nonce, await lock(lines, nonce, pad(utf8(line), PAD), about)));
  };
  const decLine = async (about: string, text: string): Promise<string | null> => {
    const b = await unbox(lines, text, about);
    return b && unpad(b);
  };

  return {
    public: note.public,
    async encode(path, text) {
      // Nothing is kept after the last line, so what's added to a table on two devices lands at the very end
      // of both files. Sync gives up on an addition whose surroundings have moved more than a few lines.
      const all = text.endsWith("\n") ? text.slice(0, -1).split("\n") : [...text.split("\n"), NO_END];
      const body = await Promise.all(all.map((l) => (isDamaged(l) ? Promise.resolve(l.slice(DAMAGED.length, -2)) : encLine(`line ${path}`, l))));
      return `${[MARK, await encLine("path", path), ...body].join("\n")}\n`;
    },
    async decode(raw) {
      const copies: string[][] = [];
      for (const l of raw.split("\n").map((x) => x.trim())) {
        if (l === MARK) copies.push([]);
        else if (l && copies.length) copies[copies.length - 1].push(l);
      }
      let path: string | null = null;
      const parts: string[] = [];
      for (const [first, ...rest] of copies) {
        const p = first ? await decLine("path", first) : null;
        path = path ?? p;
        if (path === null) continue;
        const at = path;
        const body = p === null ? (first ? [first, ...rest] : rest) : rest;
        const text = await Promise.all(body.map(async (l) => (await decLine(`line ${at}`, l)) ?? `${DAMAGED}${l} |`));
        const cut = text.indexOf(NO_END);
        parts.push(cut < 0 ? text.join("\n") + (text.length ? "\n" : "") : text.filter((l) => l !== NO_END).join("\n"));
      }
      return { path, parts };
    },
    async nameFor(path) {
      return Array.from((await hmac(names, path.toLowerCase())).slice(0, 10), (b) => b.toString(16).padStart(2, "0")).join("");
    },
    async unseal(line) {
      const b = toBytes(line);
      if (!own || !b || b.length < 65 + 17) return null;
      const from = b.slice(0, 65);
      try {
        const key = await sealKey(own, await crypto.subtle.importKey("raw", from, { name: "ECDH", namedCurve: "P-256" }, false, []), from, note.public);
        const data = await unlock(key, new Uint8Array(12), b.slice(65), "brewin-ledger entry");
        return data && unpad(data);
      } catch {
        return null;
      }
    },
  };
}

// ── Entries added while locked ──────────────────────────────────────────────

async function sealKey(mine: CryptoKey, theirs: CryptoKey, from: Bytes, to: string): Promise<CryptoKey> {
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, mine, 256);
  const base = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: from, info: utf8(`brewin-ledger 1 entry ${to}`) }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
/** Encrypts to the key note's public key. What's left on the device can't open it again. */
export async function seal(pub: string, text: string): Promise<string> {
  const raw = toBytes(pub);
  if (!raw) throw new Error("The Ledger's key note is damaged.");
  const once = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const from = new Uint8Array(await crypto.subtle.exportKey("raw", once.publicKey));
  const key = await sealKey(once.privateKey, await crypto.subtle.importKey("raw", raw, { name: "ECDH", namedCurve: "P-256" }, false, []), from, pub);
  // The key is used for this one message, so a fixed nonce is safe.
  return toText(join(from, await lock(key, new Uint8Array(12), pad(utf8(text), SEALED_PAD), "brewin-ledger entry")));
}

// ── Receipts ────────────────────────────────────────────────────────────────

const FILE_MARK = "Encrypted by Brewin Ledger (file 1)\n";
const FILE_PAD = 16384;

/**
 * A picture or PDF, encrypted under a key of its own that is sealed like an entry added while locked: so one
 * can be added without the password, and only the open Ledger reads it. `as` is the name it's to be kept under,
 * which lets an encryption that was cut short be finished.
 */
export async function sealFile(pub: string, data: ArrayBuffer, as: string): Promise<ArrayBuffer> {
  const raw = random(32);
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const head = utf8(`${FILE_MARK}${await seal(pub, JSON.stringify({ file: as, key: toText(raw) }))}\n`);
  // The key is used for this one file, so a fixed nonce is safe.
  return join(head, await lock(key, new Uint8Array(12), pad(new Uint8Array(data), FILE_PAD), "brewin-ledger file")).buffer;
}
export function isSealedFile(data: ArrayBuffer): boolean {
  const mark = utf8(FILE_MARK);
  const b = new Uint8Array(data, 0, Math.min(mark.length, data.byteLength));
  return b.length === mark.length && mark.every((x, i) => b[i] === x);
}
/** Null: this key doesn't open it, or it has been damaged. */
export async function openFile(codec: Pick<Codec, "unseal">, data: ArrayBuffer): Promise<{ as: string; data: ArrayBuffer } | null> {
  if (!isSealedFile(data)) return null;
  const b = new Uint8Array(data);
  const start = utf8(FILE_MARK).length;
  const end = b.indexOf(10, start);
  if (end < 0) return null;
  try {
    const head = JSON.parse((await codec.unseal(new TextDecoder().decode(b.subarray(start, end)))) ?? "null") as { file?: unknown; key?: unknown } | null;
    const raw = typeof head?.key === "string" ? toBytes(head.key) : null;
    if (!raw || typeof head?.file !== "string") return null;
    const body = await unlock(await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]), new Uint8Array(12), b.slice(end + 1), "brewin-ledger file");
    const whole = body && unpadBytes(body);
    return whole && { as: head.file, data: whole.buffer };
  } catch {
    return null;
  }
}
