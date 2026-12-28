# Brewin Ledger

Keep track of your money in Obsidian. Log what you spend in a few seconds, and see where it goes, what's
coming out and what you're worth. Everything is a plain note or table you can read and edit by hand.

It only records. It never moves real money.

---

## At a glance

**Log**
- [**Quick add**](#quick-add): amount, what, Save.
- [**Bills and repeats**](#bills-and-repeats) that post themselves on their date, and what to set aside for yearly
  ones.
- [**Moving money**](#moving-money) between your accounts.
- [**Receipts and invoices**](#receipts-and-invoices) on any entry.
- **Nothing spent today:** one tap, and a day with no spending still counts as logged.
- [**Check against the bank's file**](#check-against-the-banks-file): what's missing or different, read on the
  device.
- [**Check against a statement**](#check-against-a-statement): tick entries off until they add up, then agree it.
- [**Payslips**](#payslips): gross pay, tax, National Insurance and pension, with the PDF and tax-year totals.

**See**
- [**Month**](#month): what's left to spend, and each category against its budget, with a warning when one is
  heading over.
- [**Budgets that bend**](#budgets-that-bend): what's left carries into next month, or a different budget for
  December alone.
- [**Needs, wants, kept**](#needs-wants-kept) against 50/30/20, with a savings rate.
- [**Worth**](#worth): accounts, net worth and goals, with what you can reach now kept apart from what's invested.
- [**Loans, cards and investments**](#loans-cards-and-investments): when a loan is paid off, what a card statement
  wants, and what an investment has grown by.
- [**ISA allowance and deposit protection**](#isa-allowance-and-deposit-protection), with the limits in settings.
- [**Lent and borrowed**](#lent-and-borrowed) money, and settling it.
- [**Credit at a service**](#credit-at-a-service): money paid in ahead to a VPN or email provider, with a warning before it runs out.
- [**Precious metals**](#precious-metals): gold and silver you hold, by metal and product, at live spot prices,
  with sales and the gain or loss on each, in a Metals tab.
- [**Ahead**](#ahead): the next 12 months, what your savings will earn, and a warning when an account runs short
  before pay day.
- [**Reports**](#reports): the month in review, the year by category, and trends for a category or a payee.
- [**Export**](#export) a range of entries and their receipts as a .zip.
- [**Search**](#search) every entry, in every month, and change several at once.
- [**Tags**](#tags) for a trip or a house move, with a total and a budget.
- [**Weekly money check**](#weekly-money-check): about two minutes on a Sunday.

**Share and protect**
- [**Joint money**](#joint-money), kept apart from yours.
- [**A password**](#a-password), if you want one.
- **Undo**, under ⋯ at the top, for every change, deleted bills, goals and accounts included. It asks before deleting them.

## Installing

Install it from this repository with [BRAT](https://github.com/TfTHacker/obsidian42-brat). Or copy
`main.js`, `manifest.json` and `styles.css` from the latest release into
`<vault>/.obsidian/plugins/brewin-ledger/`, then enable **Brewin Ledger** under *Settings → Community
plugins*.

## Getting started

1. Open it from the wallet icon in the ribbon.
2. Add your accounts, with what's in each today.
3. Add your bills and your salary.
4. Log what you spend with **＋**.
5. Give your categories a monthly budget when you're ready.

---

## Features in more detail

Each section says what the feature is for. Open **More** for the details.

### Quick add

Amount, what, Save. Someone you've paid before brings their category and account back.

<details><summary>More</summary>

- **Favourites:** something bought often for the same amount shows as a chip, *Flat white · £3.20*. One tap logs
  it for today.
- **Log again**, under ⋯ on any entry, opens a new one filled in like it, dated today.
- **Split** a purchase between categories: the parts must add up to the total. Each part is its own entry, and
  opening any of them shows the whole purchase.
- **＋ New category…** at the end of the category list adds one without leaving the window. `Food / Takeaway`
  adds a subcategory.
- **Tick a habit:** pick a Brewin Habits habit in settings, and logging anything today ticks it. Habits is told
  yes, never an amount.

On a phone, make a home-screen shortcut to one of these:

| Link | Does |
| --- | --- |
| `obsidian://brewin-ledger` | opens quick add |
| `obsidian://brewin-ledger?amount=4.50&what=Coffee` | opens it filled in |
| `obsidian://brewin-ledger?move=1` | opens it on *Moved* |
| `obsidian://brewin-ledger?tab=bills` | opens a tab: `month`, `bills`, `worth`, `ahead` |

</details>

### Bills and repeats

Bills, salary and regular transfers post themselves. See what's still to come, what a year costs and which
prices went up.

<details><summary>More</summary>

- Set *Repeat* on any entry, and the next ones post themselves.
- Posting happens while Obsidian is open and the Ledger is unlocked. Anything missed is caught up on its right
  date.
- A bill dated the 31st falls on the last day of a shorter month.
- If two devices post the same bill, it counts once. A posting you delete doesn't come back.
- **Contracts and free trials:** give a bill the day it ends. The Ledger warns a month before a contract ends and
  a week before a trial starts charging. A Brewin Planner reminder can be added; it doesn't name the bill.
- **Looks like a bill:** something you log by hand on a steady rhythm, for about the same amount, is offered as a
  bill. *Not a bill* stops it being offered.
- **Set aside:** a bill that comes less often than every two months, such as car insurance, shows what to put by
  each month and what should be there already. Pick a pot in *Set aside in* and the Bills tab says whether it holds
  enough.

</details>

### Moving money

Moving money between your own accounts is neither income nor spending, so your net worth doesn't change.

### Receipts and invoices

Add a photo or a PDF to any entry. It's renamed to match: `2026-12-11 Corner shop 45.20.jpg`.

<details><summary>More</summary>

- Take a photo or choose a file on a phone. Pick, paste or drop one on a computer.
- If the entry changes, so does the file's name. A second file with the same name gets `(2)`.
- Pictures are saved as JPEGs of up to 4 megapixels, without the place and time a camera adds. PDFs are kept as
  they are, up to 25 MB.
- Deleting an entry deletes its receipts. Undo brings them back.
- A file you put in `Receipts` by hand is listed as having no entry, so you can make one from it.
- **Obsidian Sync:** turn on *Images* and *PDFs* on each device. Its Standard plan leaves out files over 5 MB.

</details>

### Month

What's left to spend after the bills still to come, a bar for each category, and your entries by day and week.

<details><summary>More</summary>

- A card purchase counts on the day you buy. Paying the card off is a transfer.
- A budget change counts from this month. Earlier months keep the budget they had, kept in `Budget.md`
  under *Other months*.
- Renaming a category renames it in past entries, bills and planned costs too.
- *Nothing spent today* logs a day with nothing spent. Spend something later that day and it goes.
- A refund takes money off its category. It isn't income.
- **Heading over:** from the 5th, a category under budget but spending fast enough to pass it, bills still to come
  included, says how far over it's heading and from which day. Bills don't set the pace.

</details>

### Budgets that bend

A budget for each category, and two ways to bend it: carry what's left over, or give one month its own figure.

<details><summary>More</summary>

- **Carries over**, in the budget window: what's left and what's overspent, only what's left, or only what's
  overspent goes into next month. It counts from the month it was turned on.
- A month with something carried in says how much under its category.
- **Budget for (month) only**, under ⋯ beside Where it went, sets budgets for that month alone. The usual figure is shown beside each one;
  put it back to undo it.
- Both are kept in `Budget.md`, under *Carry over* and *Other months*.

</details>

### Needs, wants, kept

What came in, split into needs, wants and what was kept, against 50/30/20 or your own split.

<details><summary>More</summary>

- Mark each category a need or a want in the budget window, or from *Sort* on the card.
- What was kept is the savings rate: what came in and wasn't spent.
- In the current month, pay still to come from your bills counts, so the shares mean something before payday.
- Categories not yet sorted show on their own line.
- Change the split in settings: *Needs, wants, kept*.

</details>

### Worth

Your accounts by bank, net worth over time, and when you'll reach your goals.

<details><summary>More</summary>

- **By bank or by kind:** accounts are listed under their bank, A to Z, each bank with its total, so they're
  easy to check against the bank's app. Inside a bank, a line and a small heading split them by kind. *By kind*
  lists them under Current, Savings and so on instead, with a line between kinds. The choice is kept on each device.
- **A colour for each bank:** tap a bank's name to give it one of eight colours from your theme, or none. It shows
  as a bar down the bank's side, and *By kind* puts it beside the bank's name on each account. Colours are kept in
  `Banks.md`, so they're the same on every device.
- **Pots** split an account into parts, each with its own balance: an ISA with a holiday pot. The account shows
  them added up.
  - Filling a pot moves money out of its account's own balance. Closing one puts it back.
  - A pot takes its account's bank, group, owner and interest, unless it has its own interest.
- **Goals** can be kept in an account, with its pots, or in one pot.
- **Balance check:** type what the bank says. Any difference is added as an *Adjustment* you can see.
- Open an account to see its entries, with the balance after each.
- An account with a typed value changes when you move money in or out, until you type the next value.
- The net worth line splits into what you can reach now, invested, pensions, lent and owed.
- **Goals** can be paused, marked finished, and put in order with the arrows. A target can be *months of
  spending* instead of a figure: it follows what a month usually costs.
- **What you own** (off by default): one line with what Brewin Inventory says you paid for what you own. It isn't
  added to net worth.
- Changing an account's interest rate keeps the old one, with the day it changed.

</details>

### Loans, cards and investments

Owed money and invested money, each with what matters about it.

<details><summary>More</summary>

- **Loans and mortgages** (groups *Loan* and *Mortgage*): what's left, how the next payment splits between
  interest and what's owed, the month it's paid off, and what paying more each month saves. The payment is the
  regular transfers into it, or the figure typed on the account.
- **Credit cards:** give the statement day, the day payment is due and where it's paid from. The card shows what
  the last statement wants and what's been paid since; the Month tab says when it's due within a week, and Ahead
  lists the payments to come.
- **Investments and pensions:** a typed account can hold units, so the price per unit gives its worth. It shows
  what was paid in against how it has grown.

</details>

### ISA allowance and deposit protection

What's gone into your ISAs this tax year, and your cash per bank against what's protected.

<details><summary>More</summary>

- **ISA allowance:** money moved into ISAs from outside them between 6 April and 5 April, against the allowance,
  the cash ISA limit and the Lifetime ISA limit. Interest, growth and moves between ISAs don't count; taking money
  out doesn't give allowance back.
- The limits are settings, because the rules change.
- **Deposit protection:** cash per banking licence against the limit per person, a joint account counting half.
  Brands that share a licence are put together with *Banking licence, if shared* on the account.

</details>

### Lent and borrowed

Someone you lend to, or borrow from, is an account in the group *Person*.

<details><summary>More</summary>

- Its balance is what they owe you, or a minus when you owe them.
- *Lend* and *Settle* are moves, so they're neither spending nor income and net worth doesn't change.

</details>

### Credit at a service

Some services take money in ahead, such as a VPN, an email provider or an app store, and take each renewal out
of that credit. Each is an account in the group *Credit at a service*.

<details><summary>More</summary>

- **Topping up** is *Move money* into it, or **Top up** in its window. It's a move, so it isn't spending.
- **Renewals** are bills paid from it (*Add a renewal* in its window). Each counts as spending in the month it
  renews, in its own category, whenever the money went in.
- **Its window** lists the coming renewals, which ones the credit covers, and how much short the first one it
  doesn't is, with a top-up ready to save. Its row on *Worth* says how far the credit goes.
- **Running out:** within 31 days of a renewal the credit won't cover, the Month tab says so, with *Top up*
  filled in from where the last top-up came from. It's part of the *Running short* switch.
- **The months ahead:** a regular top-up counts with the bills, and the part of a renewal the credit can't
  cover comes out of everyday money on its day.
- It isn't everyday money, savings or a bank deposit: no interest, no deposit protection, and the weekly check
  asks for its balance once a month, not once a week.

</details>

### Precious metals

Gold, silver, platinum and palladium you hold yourself, one note per purchase (a *lot*), in the **Metals** tab,
valued at live spot prices, with sales and the gain or loss on each.

<details><summary>More</summary>

- **The Metals tab** appears once you have a purchase. Across the top: the cost of what you hold, all in; its
  melt value at today's spot; the gain or loss on it; and the gain or loss on what you've sold. Under them, the
  spot prices, how old they are, where they came from and the exchange rate used, with *Refresh prices*. Then
  what you hold by metal, then product: how many, the fine weight, the average cost per troy ounce of pure
  metal, the cost, the melt value, the gain or loss, and the premium paid over the metal's worth on the day
  (from the purchases that have the day's spot price, and it says how many). Tap a product for its purchases,
  and a purchase to change it. Sort by any column; the order is kept on each device. Filter by metal, form,
  where it's kept and CGT status (each only when there's a choice to make); filters last while the Ledger is
  open, and the figures across the top stay those for everything.
- **Breakdown:** what's held by metal as one bar, each metal always in its own colour and named with its value
  and share (at melt value when every metal has a price, otherwise all at cost); and cost basis over time,
  stepping up at each purchase and down at each sale, with today's melt value as a ring at the end. There's
  no value line: past prices aren't free from the price source, and it says so rather than drawing a guess.
- **Where it's kept:** each place with how many items, the melt value (and cost) and how many are CGT exempt,
  and the total: the view for checking insurance cover. Melt value is the metal alone; replacing coins costs more.
- **Recent activity:** the last 10 purchases and sales, newest first. Tap one to open it.
- **Prices** come from gold-api.com (see [Network use](#network-use)), in pounds converted from dollars at the
  rate it gives, which is shown. The last ones are kept on the device. One older than *Keep a price for* is
  shown with its age, in a warning colour ("Out of date: spot as of 3 days ago"), never as today's. If a
  refresh fails, the tab says why, once, and keeps the last price; it doesn't try again by itself until that
  time has passed. With no price for a metal you hold, there's no melt value rather than a guess. Everything
  else works with no network at all.
- **In your net worth** the Metals account is worth its melt value at the last price (its row on *Worth* says
  how old), or what it cost when there's no price. Past month ends are at cost: there are no past prices.
- **Recording a sale** (*Record a sale* on the tab, *Sell some* under a product, or the command): pick the
  product and how many, and enter what reached you after fees (and the fees, for the record). It fills in which
  purchases they come from, oldest first, and shows for each what it gets, what those items cost and the gain or
  loss, marked exempt where the purchase is outside Capital Gains Tax, then the total split into the part CGT
  applies to and the exempt part. Change how many come from each purchase if you like (for tax the choice can
  matter); *Oldest first* puts it back. It won't save until the split adds up to the sale. What was received is
  shared between the purchases by how many came from each, to the penny.
- **Paid into** logs what you received as a move out of the *Metals* account, so selling isn't income. It's
  left empty for a sale from before the Ledger began.
- **Sales** are listed on the tab, newest first, with the gain or loss on each, and a line for this UK tax
  year (6 April to 5 April): the gain or loss on items CGT applies to, and on exempt ones. A record, not the tax
  owed. Tap a sale to change or delete it; its move changes or goes with it.
- **A lot is never changed by a sale.** Selling writes a sale note against it, and what you hold is worked out
  from both. Changing a lot is for putting a mistake right: with a sale against it, the window says what it
  affects, it can't hold fewer than were sold, and it can't be deleted until the sale is.
- **Presets** fill in a product's weight, fineness and Capital Gains Tax status: Britannias, Sovereigns,
  Krugerrands, Maple Leafs and bars from 1oz to 1kg, plus your own (*Save these details as a preset*, kept in
  `Metals/Presets.md`). Every field stays yours to change.
- **As you type** it works out the fine weight and what you paid per troy ounce of pure metal, which shows a
  mistyped weight or fineness before it's saved. With the spot price on the day, it shows the premium paid too.
- **Wrong values are refused, not corrected,** with the reason next to the field: fineness is 0 to 1, quantity
  a whole number from 1, weight more than 0, and the date not in the future.
- **Capital Gains Tax:** UK legal tender coins are outside it; bars and foreign coins aren't. The box starts as
  a guess from the product's name, or the preset's value, and says which until you set it. It's a record, not
  tax advice.
- **Paid from** logs the total as a move into the *Metals* account, so buying isn't spending. It's left empty
  for a purchase from before the Ledger began. The Metals account is made with your first purchase and is
  worth what its lots cost, until live prices come.
- **Invoices** attach like receipts and are named after the purchase.

</details>

### Ahead

The next 12 months of income, bills, planned costs and everyday spending, with the lowest point. Try "what if I
saved more" without changing anything.

<details><summary>More</summary>

- **Savings and pots:** what each will hold in a year, with the regular transfers in and the interest at today's
  rate. They're marked in their own colour and underlined, here and in each month's *Moved to savings* line.
- **Card payments** still to come, from the last statement and the next one so far.
- **Running short:** an account you spend from that will dip below zero before pay comes in, with the bills still
  to come and an ordinary week's spending, is flagged on the Month tab with *Move money*.
- What-if saving goes to your first goal.

</details>

### Search

Find any entry by its name, amount, account, category, note or date, or by whether it has a receipt.

<details><summary>More</summary>

- Every word must match: `tesco groceries` finds both.
- `>50`, `<10` or `=12.50` match amounts. `2026-11` or `november` match a month.
- The total in and out of what's found is shown above the list. Tap one to open it.
- **Select** to tick several and give them a new category, account or name in one go. Undo puts them back.

</details>

### Tags

Something that cuts across categories, such as a trip or a house move: write `#paris-trip` in an entry's note.

<details><summary>More</summary>

- The Month tab lists each tag with what it adds up to, when, and its biggest categories. Tap one to see its
  entries.
- **Budgets** gives a tag one figure for everything in it, whatever its category.
- Tags used lately are offered as chips under the note when adding.
- Tag budgets are kept in `Budget.md` under *Tags*.

</details>

### Check against the bank's file

Download a CSV statement from your bank and pick it: the Ledger lists what's in both, what's missing, what
differs and what's only in the Ledger. Only what you tick is added or changed.

<details><summary>More</summary>

- The file is read on the device. It isn't saved or sent anywhere.
- The columns are guessed from the headings and what's in them: one amount column, or paid out and paid in.
  Open *Columns* to change them, or the date order, or to say spending is shown as plus.
- An entry counts as in both when the amount matches and the dates are within 3 days of each other.
- Something added from the file takes its category from an earlier entry with the same name, or is marked to
  sort.
- Moves between an account and its own pots are left out: the bank never sees them.
- Open an account and choose *Check a bank file*, or use the command.

</details>

### Check against a statement

Open an account and choose *Check against a statement*: type the day it ends and its closing balance, then tick
the entries it shows.

<details><summary>More</summary>

- It starts the day after the last statement you agreed, from that statement's balance.
- Once the ticked entries bring it to the closing balance, *Agree* saves the day and the balance on the account.
- After that, changing the date, amount or account of an entry on or before that day, or deleting one, asks
  first: the statement wouldn't add up any more. Its name, category and note can change freely.
- Moves between an account and its own pots are left out, as the bank never sees them.

</details>

### Payslips

Add a payslip from *Reports → Pay*, or the command: paid on, gross pay, income tax, National Insurance, pension,
and anything else taken off.

<details><summary>More</summary>

- Take-home is worked out, and anything that doesn't add up is pointed out.
- It's matched to the pay of that amount within four days. Not logged yet, it can be added as income.
- The PDF is kept with that pay, like a receipt: renamed with it, and encrypted with the rest when the Ledger is.
- *Pay* shows the tax year (6 April to 5 April) added up, each deduction as a share of gross, to check against
  your P60.

</details>

### Reports

**Reports** under ⋯ at the top, or the command. Worked out when you open it, and never saved to a note.

<details><summary>More</summary>

- **Month:** came in, spent and kept against the month before, the savings rate, the categories that changed most
  against the three months before, the five biggest costs, and regular payments that now cost more. *Month in
  review* on the Month tab opens the month you're looking at.
- **Year:** a calendar or tax year, each month's spending as a bar with what came in across it, and each category
  with its monthly average and the change on the year before. Averages count from the month you started.
- **Trends:** one category or payee over 12 or 24 months: its average, highest month, the last three months
  against the three before, and its entries a tap away. *Trend* on a category, or the trend button on an entry,
  opens it.

</details>

### Export

*Export entries* in Reports, or the command: pick the dates and an account, and you get a .zip of `entries.csv`
and a `receipts` folder.

<details><summary>More</summary>

- The CSV opens in a spreadsheet: amounts as numbers, text that looks like a formula kept as text.
- Receipts are named after their entry, even from an encrypted Ledger.
- **The copy isn't encrypted.** The window says so before you export. Keep it out of synced folders and delete
  it when you're done.
- On a phone it goes to the share sheet.

</details>

### Weekly money check

Four steps, about two minutes. The Ledger offers it on Sundays, or after a week without one.

<details><summary>More</summary>

1. **Sort:** entries added while locked whose category or account was a guess.
2. **Balances:** accounts not checked in the last week. Type what the bank says.
3. **Bills:** amounts to confirm, draft bills, and what's due this week.
4. **Settle up** with the joint account.

Each step says when there's nothing to do. *Done for this week* stops it being offered until next Sunday.

</details>

### Joint money

The joint account has its own view and budget. Mark something you bought for it as *For joint*, and settle up
later with one transfer.

<details><summary>More</summary>

- What you pay into the joint account counts as your spending, under *Joint*.
- A *For joint* purchase isn't your spending. It's owed to you until you settle up.
- The joint account and other people's accounts aren't in your net worth.

</details>

### A password

Encrypts the notes and locks the dashboard. You can still add an entry while it's locked.

**If you lose both the password and the recovery code, the figures are gone.** Nobody can recover them.

<details><summary>More</summary>

**Turning it on:** *Settings → Password → Encrypt the Ledger*. Choose a password and save the recovery code. Do
it on one device, let it sync, then unlock on the others. All of them need version 1.1 or later.

**While it's on**

- It locks after 5 minutes unused (a setting), when Obsidian closes, and from the lock button. While unlocked,
  figures are covered when Obsidian isn't in front.
- An entry added while locked can't be read back until you unlock. Then it takes its category and account from
  the last entry by that name, or is listed for you to sort.
- Encrypted notes can't be searched, edited by hand or used in Bases and Dataview. Bills post when you unlock.
- Receipts are encrypted too, under coded names. *Save a copy* writes a plain one.
- Turning it off writes the plain notes back.

**What it doesn't hide**

- That a ledger exists, roughly how many entries and receipts it has, the kind and rough size of a receipt, and
  when anything changed.
- Anything on a device that's unlocked or has malware.
- Plain copies from before: file recovery, Sync's version history, git and backups.

**How it works**

- A random key encrypts each line with AES-256-GCM. Working line by line lets Sync merge entries from two
  devices.
- `Key.md` holds that key, locked by your password and by the recovery code (PBKDF2-SHA256, 600,000 rounds).
  It's safe to sync and back up. Never delete it.
- Entries added while locked use a public key (ECDH P-256), and so does each receipt.
- It uses only the browser's built-in Web Crypto.

**Testing:** *Settings → Password → Test the recovery code* checks the code you saved opens it. *Settings →
Backups → Test a backup* opens a backup file you pick in memory with your key and counts what's in it.
Neither changes anything.

**Without Obsidian:** `npm run tool` builds `brewin-ledger-open.cjs`, which reads the folder or a `.tar.gz` backup
of it: `node brewin-ledger-open.cjs <Ledger folder or backup> <new folder>`.

</details>

---

## Settings

In pages. **General:** the folder, a note that new ones link up to, the currency, whether bills post themselves,
the budget, the phone shortcut, a habit to tick, the password (with how soon it locks, and a test of the recovery
code), and a test of a backup.

**Features**, each with a switch, so anything you don't use can go: goals, needs/wants/kept (with its shares),
spending pace, running short, looks like a bill, ISA allowance (with its limits), deposit protection (with its
limit), receipts, payslips, metal prices (where from, or off, and how long a price is kept), and What you own
(off at first). Off only hides it: the notes stay as they are.

---

## Reference

### The notes

All in one folder (`Ledger` by default).

<details><summary>More</summary>

| Path | Holds |
| --- | --- |
| `Transactions/2026-12.md` | a month, one row per entry |
| `Accounts/*.md` | one per account or pot: bank, group, owner, opening balance and date, or typed values |
| `Bills/*.md` | one per bill, income or regular transfer |
| `Goals/*.md` | target, date and the accounts that count |
| `Payslips/*.md` | date, employer, gross, tax, national insurance, pension, student loan, other deductions, net, and the ID of its pay |
| `Metals/Lots/*.md` | one per purchase of metal: date, metal, form, product, quantity, weight and unit, fineness, paid, VAT, dealer, storage, CGT, invoices, and the ID of its payment |
| `Metals/Sales/*.md` | one per lot a sale drew from: the sale's ID, the lot, quantity, received, fees, buyer, and the ID of the move its money came in by |
| `Metals/Presets.md` | your own metal presets, as a table |
| `Banks.md` | a colour for each bank, as a table: `\| Bank \| Colour \|` |
| `Receipts/*` | pictures and PDFs |
| `Budget.md` | monthly amounts by category, yours and the joint account's, then *Other months*, *Tags*, *Carry over*, *Needs and wants* and *Not bills* |
| `Planned.md` | one-off costs still to come |

A month's table is `| Date | Amount | What | Category | Account | For | Note | ID | Receipt |`. Spending is
negative. The parts of a split purchase share an ID stem: `abc~1`, `abc~2`. A day with nothing spent is an entry
of `0.00` in the category *Nothing spent*. A transfer has `From → To` as its account. A pot has `pot of: "[[ISA]]"`. Accounts may also have `rates`, `statement day`, `payment day`,
`pays from`, `payment`, `units`, `paid in`, `isa`, `licence` and `agreed` (each statement's last day and balance); bills `set aside`, `renews` and `trial`; goals
`months`, `order` and `done`. A row that can't be read is
left as written and listed under *Needs a look*.

</details>

### In a note

A `brewin-ledger` code block shows what's left to spend and the next two weeks' bills.

<details><summary>More</summary>

Options, one per line: `show: week` for the days logged this week, `amounts: no` to leave out every figure. It
writes nothing into the note.

</details>

### Commands

Open the Ledger · Add an entry · Nothing spent today · Search entries · Weekly money check · Check against the bank's
file · Add an account · Add a pot to an account · Move money between accounts · Settle up with the joint account ·
Plan a cost · Reports · Add a payslip · Add a metal purchase · Change a metal purchase · Record a metal sale · Export entries and receipts · Check an account against a statement · Test a
backup · Lock the Ledger · Undo the last change

### Network use

Only for metal prices, and only from [gold-api.com](https://gold-api.com) (free, no key, no account). It's asked
when you open the Metals tab and the last prices are older than *Keep a price for* (15 minutes at first), or when
you tap *Refresh prices*: never when Obsidian starts, never in the background, one request per metal you hold, a
little over a second apart. Each request names a metal and a currency (`/price/XAU/GBP`) and nothing else; nothing
about what you hold or paid is sent. Turn it off under *Metal prices* in the settings, and metal is valued at
cost. Nothing else in the Ledger uses the network.

### Vault access

It reads and writes only its own folder, through Obsidian. It never opens other files on your device itself:
*Test a backup* and adding a receipt read only the file you pick in your system's file picker, and write
nothing outside the folder. Its settings hold no amounts, account names or payees. Unless you turn on
encryption, your figures are plain text, so keep the folder out of any git repository you back up to.

### Clipboard

*Copy* next to the recovery code writes the code to the clipboard, only when you tap it. Pasting a picture
into a receipt window reads what you paste, only then. Nothing else reads or writes the clipboard.

### Building

```bash
npm install
npm test
npm run build
npm run tool     # the rescue tool
```

MIT licensed.
