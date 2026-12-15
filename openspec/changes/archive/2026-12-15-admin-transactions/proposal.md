## Why

Every ECO and XP change is now one row in `ledger_entries`, but nobody can look at those rows: the only view is a database shell. An admin who is asked "why did I get this?" or "what did we give out last month?" needs a page. The history imported from Offcoin needs extra help, because it names tasks by id, says "API: addXp" where it recorded no reason, and never says who gave a reward.

This PR must not merge before cutover. It stacks on `feat/boost-and-thanks` (PR #28), and `ledger_entries` does not exist in production yet. A merge to `main` deploys within a minute.

## What Changes

- New admin page `/org/transactions`, "Transactions" in the Admins part of the menu next to System logs. Read-only.
- It lists every ledger row, newest first, 50 per page: date, member, ECO, XP, type in everyday words, reason, and who caused it. The reason links to the task and the member's name to their profile, where those pages exist.
- Filters by member, type and date range, kept in the URL, with the number of transactions and the ECO and XP totals for the filter.
- A CSV download of the current filter (`GET /api/admin/transactions/csv`), admin only, safe to open in a spreadsheet.
- Imported rows are made readable when they are shown. The stored rows never change:
  - a Puckstack task id in the reason becomes the task's title, with a link
  - "API: addXp" becomes the reason of the reward or payment it belongs to, or "Imported XP" when that is not certain
  - the steward who gave a reward is taken from `reward_grants`

## Left out on purpose

- **Editing, deleting or adding transactions**: the ledger is append-only, and corrections have their own code path.
- **A page for members' own history** and **the balance after each transaction**: not asked for now.
- **Showing the ECO and XP of one imported event as one line**: Offcoin stored two transactions, and the page shows what is stored.
- **A migration**: none is needed. The design says when an index would be.
- **The text of a thank-you note**: the ledger never quotes it, so that hiding a note hides it everywhere. This page keeps to that.

## Capabilities

### New Capabilities

- `admin-transactions`: who may see the list, what a line shows, how imported lines are made readable, filters, paging, totals and the CSV file.

### Modified Capabilities

None.

## Impact

- Isomorphic: `$lib/transactions.ts` (new: type labels, row type, filter ↔ URL), `$lib/nav.ts`.
- Server: `$lib/server/transactions/imported.ts` (new: the rules for imported rows, pure), `$lib/server/transactions/queries.ts` (new: filter parsing and reads), `$lib/server/csv.ts` (new).
- Routes: `/org/transactions`, `/api/admin/transactions/csv`.
- No schema change, no new dependency, no new environment variable. No writes to any table.
