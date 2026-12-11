// brewin-ledger-open: reads an encrypted Ledger without Obsidian, from its folder or from a backup.
//   brewin-ledger-open <Ledger folder or ledger-….tar.gz> <new folder for the plain notes>
// Asks for the password, or the recovery code. Changes nothing in what it reads.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { isDamaged, isEncrypted, openKey } from "../src/crypto";
import { sortMonth } from "../src/table";

const stop = (why: string): never => {
  console.error(why);
  process.exit(1);
};
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.isFile() ? [join(dir, e.name)] : []));

/** Asks without showing what's typed; piped in, it reads one line. */
function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
  return new Promise((done) => {
    rl.question(question, (a) => {
      rl.close();
      process.stdout.write("\n");
      done(a);
    });
    if (process.stdin.isTTY) (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = () => undefined;
  });
}

async function main(): Promise<void> {
  const [from, to] = process.argv.slice(2);
  if (!from || !to) stop("Use: brewin-ledger-open <Ledger folder or backup .tar.gz> <new folder for the plain notes>");
  if (!existsSync(from)) stop(`There's nothing at ${from}.`);
  const out = resolve(to);
  if (existsSync(out) && readdirSync(out).length) stop(`${out} isn't empty. Name a new folder.`);

  let dir = resolve(from);
  let temp = "";
  if (!statSync(dir).isDirectory()) {
    temp = mkdtempSync(join(tmpdir(), "ledger-"));
    process.on("exit", () => rmSync(temp, { recursive: true, force: true }));
    execFileSync("tar", ["-xzf", dir, "-C", temp, "--no-same-owner"]);
    dir = temp;
  }
  const key = walk(dir).find((f) => f.endsWith(`${sep}Key.md`)) ?? stop("There's no Key.md there, so these notes aren't encrypted or can't be opened.");
  dir = dirname(key);

  const keyText = readFileSync(key, "utf8");
  const secret = await ask("Password, or recovery code: ");
  const codec = (await openKey(keyText, secret, "password")) ?? (await openKey(keyText, secret, "recovery")) ?? stop("That doesn't open it.");

  let n = 0;
  let damaged = 0;
  const closed: string[] = [];
  const save = (rel: string, text: string) => {
    let at = resolve(out, rel);
    if (!at.startsWith(out + sep)) return void closed.push(rel);
    for (let k = 2; existsSync(at); k++) at = resolve(out, rel.replace(/\.md$/, ` (copy ${k}).md`));
    mkdirSync(dirname(at), { recursive: true, mode: 0o700 });
    writeFileSync(at, text, { mode: 0o600 });
    n++;
  };
  mkdirSync(out, { recursive: true, mode: 0o700 });
  for (const f of walk(dir).filter((x) => x.endsWith(".md") && x !== key)) {
    const raw = readFileSync(f, "utf8");
    const rel = f.slice(dir.length + 1);
    if (rel === "Added while locked.md") {
      const got = await Promise.all(raw.split("\n").map((l) => l.trim()).filter((l) => l && !l.includes(" ")).map(async (l) => (await codec.unseal(l)) ?? "(can't be opened)"));
      if (got.length) save("Added while locked.txt", got.join("\n") + "\n");
    } else if (!isEncrypted(raw)) save(rel, raw);
    else {
      const d = await codec.decode(raw);
      if (d.path === null) closed.push(rel);
      else for (const part of d.parts) {
        damaged += part.split("\n").filter(isDamaged).length;
        save(d.path, d.path.startsWith("Transactions/") ? sortMonth(part) : part);
      }
    }
  }
  console.log(`${n} notes written to ${out}, as plain text. Delete that folder when you've finished with it.`);
  if (damaged) console.log(`${damaged} damaged lines couldn't be opened. They're marked with ⚠.`);
  if (closed.length) console.log(`${closed.length} notes couldn't be opened: ${closed.join(", ")}`);
}
void main();
