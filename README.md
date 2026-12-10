# Brewin Ledger

Keep track of your money in Obsidian: log what you spend in a few seconds, and see where it goes, what's coming out, what you're worth and what the months ahead cost. Everything is a plain note or a table in one, readable and editable by hand.

## At a glance

- **Quick add.** Amount, what, Save. A payee you've used before brings its category and account back.
- **Month.** What's left to spend after the bills still to come, a bar per category against its budget, and the entries by day with a total for each day and week.
- **Bills.** Bills, salary and regular transfers post themselves on their date. What's still to come, what a year costs, which prices went up.
- **Worth.** Accounts by group, net worth over time, goals and when you'll reach them.
- **Ahead.** The next 12 months: income, bills, planned costs and everyday spending, with the lowest point. Try "what if I saved more" without changing anything.
- **Joint money, kept apart.** The joint account has its own view and budget. Mark something you bought for it as *For joint* and settle up later with one transfer.
- **Balance check.** Type what the bank says. Any difference is added as an *Adjustment* you can see.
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
| `Budget.md` | Categories with monthly amounts, yours and the joint account's |
| `Planned.md` | One-off costs still to come |

A month's table: `| Date | Amount | What | Category | Account | For | Note | ID |`. Spending is negative. A transfer has `From → To` as its account. A row that can't be read is left as written and listed under *Needs a look*.

</details>

<details>
<summary><strong>How the figures work</strong></summary>

- Moving money between your own accounts is neither income nor spending.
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

`obsidian://brewin-ledger` opens quick add, so a home-screen shortcut to it logs a purchase without finding the app first. It can be filled in: `obsidian://brewin-ledger?amount=4.50&what=Coffee`. `obsidian://brewin-ledger?tab=bills` opens a tab (`month`, `bills`, `worth`, `ahead`).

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

Open the Ledger · Add an entry · Settle up with the joint account · Plan a cost · Undo the last change

</details>

## Privacy

The plugin makes no network requests. It reads and writes only its own folder, and its settings hold no amounts, account names or payees. Your figures are plain text in the vault: if the vault is backed up to a git host, keep the folder out of it.
