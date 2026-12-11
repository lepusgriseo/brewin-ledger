# Brewin Ledger

Keep track of your money in Obsidian: log what you spend in a few seconds, and see where it goes, what's coming out, what you're worth and what the months ahead cost. Everything is a plain note or a table in one, readable and editable by hand.

## At a glance

- **Quick add.** Amount, what, Save. A payee you've used before brings its category and account back.
- **Month.** What's left to spend after the bills still to come, a bar per category against its budget, and the entries by day with a total for each day and week.
- **Bills.** Bills, salary and regular transfers post themselves on their date. What's still to come, what a year costs, which prices went up.
- **Worth.** Accounts by group, net worth over time, goals and when you'll reach them.
- **Ahead.** The next 12 months: income, bills, planned costs and everyday spending, with the lowest point. Try "what if I saved more" without changing anything.
- **Pots.** Split an account into parts: an ISA with a holiday pot and a small emergency fund. Each has its own balance, and the account shows them added up.
- **Move money between accounts.** From quick add, the Worth tab, an account, or a command. It's neither income nor spending, so your net worth doesn't change.
- **Make anything repeat.** Set *Repeat* when you log an entry, and the next ones post themselves.
- **Receipts and invoices.** Add a photo or a PDF to any entry. It's renamed to match: `2026-12-11 Corner shop 45.20.jpg`.
- **Joint money, kept apart.** The joint account has its own view and budget. Mark something you bought for it as *For joint* and settle up later with one transfer.
- **Balance check.** Type what the bank says. Any difference is added as an *Adjustment* you can see.
- **A password, if you want one.** Encrypts the notes and locks the dashboard. You can still add an entry while it's locked.
- **Undo** for every change.

<details>
<summary><strong>The notes</strong></summary>

All in one folder (a setting):

| Path | Holds |
| --- | --- |
| `Transactions/2026-12.md` | One note a month, one row per transaction |
| `Accounts/*.md` | One note per account: bank, group, whose it is, opening balance and date, or values typed in by hand |
| `Bills/*.md` | One note per bill, income or regular transfer |
| `Goals/*.md` | Target, date, the accounts that count |
| `Receipts/*` | Pictures and PDFs, named after their entries |
| `Budget.md` | Categories with monthly amounts, yours and the joint account's |
| `Planned.md` | One-off costs still to come |

A month's table: `| Date | Amount | What | Category | Account | For | Note | ID | Receipt |`. Spending is negative. A transfer has `From → To` as its account. A row that can't be read is left as written and listed under *Needs a look*.

</details>

<details>
<summary><strong>Receipts and invoices</strong></summary>

Add them when you log an entry, or open the entry later. On a phone, *Take a photo* or *Choose a file*. On a computer, pick, paste or drop one.

- The file is named after the entry's date, what it was and the amount. Change the entry and the file's name changes with it. A second one that would have the same name gets `(2)`.
- Pictures are saved as JPEGs of up to 4 megapixels, usually under 1 MB, without the place and time a camera adds. The original isn't changed. PDFs are kept as they are, up to 25 MB.
- Deleting an entry, or taking a receipt off it, deletes the file. Undo brings it back.
- A picture or PDF put in `Receipts` by hand is listed as having no entry, so you can make one from it.
- **When the Ledger is encrypted**, so are its receipts, and their files are kept under codes: a name would give the entry away. You still see the matching name in the Ledger, and *Save a copy* uses it. The copy isn't encrypted. Turning encryption off names every file to match. You can add one while the Ledger is locked.
- **Sync:** turn on *Images* and *PDFs* under Settings → Sync on each device. Sync's Standard plan leaves out files over 5 MB.

</details>

<details>
<summary><strong>Encryption and the password</strong></summary>

**Settings → Password → Encrypt the Ledger.** You choose a password and save a recovery code. Do it on one device, let it sync, then unlock on the others. All of them need version 1.1 or later.

- **If you lose both the password and the recovery code, the figures are gone.** Nobody can recover them.
- Locked, the tab and the note block show only *Unlock* and *Add*. An entry added while locked is encrypted at once and can't be read back. When you unlock, it takes its category and account from the last entry by that name, or is listed to sort. For money you moved, type part of each account's name; if it doesn't fit just one account, you're asked when you unlock.
- It locks after 5 minutes unused (a setting), when Obsidian closes, and from the lock button. While unlocked, figures are covered when Obsidian isn't in front.
- Encrypted notes can't be searched, edited by hand, or used in Bases and Dataview. Bills post when you unlock. Turning encryption off writes the plain notes back.
- It doesn't hide that a ledger exists, roughly how many entries and receipts it has, whether a receipt is a picture or a PDF and about how big, or when it changed. It can't protect a device that's unlocked, or one with malware on it.
- Plain copies from before you turned it on can remain in File recovery, Sync's version history, git and backups.

**How.** A random key encrypts each line with AES-256-GCM, and file names become codes. `Key.md` holds that key, locked by your password and by the recovery code (PBKDF2-SHA256, 600,000 rounds). It's safe to sync and back up, and must never be deleted. Notes are encrypted by line, rather than as one block, so Sync can still merge entries added on two devices. Entries added while locked use a public key (ECDH P-256), and so does each receipt, which has a key of its own. Only the browser's built-in Web Crypto is used.

**Without Obsidian.** `npm run tool` builds `brewin-ledger-open.cjs`, which reads the folder or a `.tar.gz` backup of it: `node brewin-ledger-open.cjs <Ledger folder or backup> <new folder>`. Receipts are written out under their matching names.

</details>

<details>
<summary><strong>How the figures work</strong></summary>

- Moving money between your own accounts is neither income nor spending.
- Accounts with a typed value change when you move money in or out, until you type the next value.
- A pot is an account with `pot of: "[[ISA]]"`. Filling one moves money out of its account, so your net worth doesn't change. The account's total is its own balance plus its pots, and that total is what you check against the bank.
- Pots take their account's bank, group and owner, and its interest unless they have their own. Closing a pot puts what's left back.
- A goal kept in an account counts its pots. A goal can also be kept in one pot.
- Posting happens while Obsidian is open and the Ledger is unlocked. Anything missed is caught up then, on its right date.
- The Ledger only records. It never moves real money.
- A card purchase counts on the day you buy. Paying the card off is a transfer.
- A refund takes money off its category; it isn't income.
- What you pay into the joint account counts as your spending, under *Joint*.
- A *For joint* purchase isn't your spending. It's owed to you until you settle up.
- The joint account and other people's accounts aren't in your net worth.
- A bill dated the 31st falls on the last day of a shorter month.
- If two devices post the same bill, it counts once. A posting you delete doesn't come back.

</details>

<details>
<summary><strong>On a phone</strong></summary>

`obsidian://brewin-ledger` opens quick add, so a home-screen shortcut to it logs a purchase without finding the app first. It can be filled in: `obsidian://brewin-ledger?amount=4.50&what=Coffee`. `obsidian://brewin-ledger?tab=bills` opens a tab (`month`, `bills`, `worth`, `ahead`). Add `move=1` to start on *Moved*.

</details>

<details>
<summary><strong>In a note</strong></summary>

````markdown
```brewin-ledger
```
````

Shows what's left to spend and the next two weeks' bills. Options, one per line: `show: week` for the days logged this week, `amounts: no` to leave out every figure. The block writes nothing into the note.

</details>

<details>
<summary><strong>Commands</strong></summary>

Open the Ledger · Add an entry · Add an account · Add a pot to an account · Move money between accounts · Settle up with the joint account · Plan a cost · Lock the Ledger · Undo the last change

</details>

## Privacy

The plugin makes no network requests. It reads and writes only its own folder, and its settings hold no amounts, account names or payees. Unless you turn on encryption, your figures are plain text in the vault: if the vault is backed up to a git host, keep the folder out of it.
