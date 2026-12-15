## Context

`ledger_entries` (PR #25) holds one row per change with `kind`, `source_type`, `source_id`, `actor_id`, `reason` and `created_at` in whole seconds. After cutover about 170 rows come from Offcoin (`kind = 'import'`, source `offcoin_token_tx` or `offcoin_xp_tx`), each with ECO or XP but never both.

The reason texts were checked against Puckstack's and Offcoin's source:

| Text                                                                   | Written by                                         | Holds                       |
| ---------------------------------------------------------------------- | -------------------------------------------------- | --------------------------- |
| `Task completed: <id>`                                                 | approval                                           | task id                     |
| `Task completed (dispute resolved): <id>`                              | a dispute settled for the doer                     | task id                     |
| `Released task: <id>`, `Abandoned task: <id>`, `Task taken over: <id>` | the 10% penalty                                    | task id                     |
| `Quest completed bonus: <title>`                                       | quest bonus                                        | the title, already readable |
| `API: addXp`                                                           | Offcoin, when Puckstack sent no reason with the XP | nothing                     |

The brief named the first and third. The other three come from the same code, so they get the same rule. Puckstack rounded XP as `xpFromEco` does.

## Goals / Non-Goals

**Goals:** an admin can answer "why", "who" and "how much" without a database shell; a guess is never shown as a fact; the number of queries does not grow with the number of rows.

**Non-Goals:** editing, members' own history, running balances, a migration.

## Decisions

### D1. Read in `load`, not through a JSON endpoint

The page reads in `+page.server.ts` behind `guardPage('transactions')`, like `/members` and `/tasks`. The older admin pages fetch from `/api/admin/*` on mount; that shows a spinner first, and filters in the URL would need a second path. The only endpoint is the CSV.

### D2. Both guards on the CSV

`requireAdmin` looks at the group only, while `guardPage` also needs an active membership (`admin.apps`). With `requireAdmin` alone an admin on standby would be refused the page but could still download the file. The endpoint calls `requireAdmin` as every `/api/admin` route does, then `requireCapability('admin.apps')`.

### D3. Offset paging over `created_at DESC, user_id, id`

`id` is random but unique, so the order is total and stable. `user_id` before it keeps the rows of one member in one second together. Rejected: `rowid` (a `VACUUM` may renumber it on this table), and keyset paging, which cannot jump to "page 3 of 4" and would only pay off far beyond the size of this ledger. New rows arriving while someone pages move the list by those rows. That is acceptable for an audit page.

**Index**: none added. The existing `(user_id, created_at)` serves the member filter; the unfiltered list sorts the whole table. With 100,000 rows on a laptop the first page took 30 ms, page 1,500 took 120 ms, and the full CSV (13 MB) 0.6 s. If the ledger ever outgrows that, `CREATE INDEX ledger_entries_created ON ledger_entries (created_at)` is the one to add.

### D4. Readable rows are built per batch

`describeRows(rows)` in `queries.ts` takes up to 500 ledger rows and loads what they point to with one `IN` query per table: people, task events, boosts, thanks, first steps of groups, imported tasks, grants, and the payments near `API: addXp` rows. The page passes its 50 rows. The CSV selects all rows once and passes them in batches of 500, which keeps every `IN` list under SQLite's variable limit. better-sqlite3 is synchronous, so nothing can change between the batches.

Rejected: one large query with left joins. `reward_grants` has no unique transaction id, so a join could double a row and falsify the list.

### D5. Matching `API: addXp`

Rewards given through ecohubsOS also sent XP without a reason until Offcoin accepted one. When `reward_grants` names the XP row's transaction id, the grant's own reason is used: that is a recorded link, not a match, so it comes first.

For the rest a pure function in `imported.ts`, `matchImportedXp(rows)`, pairs rows of one member by amount and time. A pair counts only when it is the only option on both sides. The second half goes beyond "exactly one match" in the brief: with one payment and two equal XP rows, each XP row has exactly one match, and one of the two would be wrong.

Candidates are imported ECO rows whose reason is a task payment or a quest bonus. The ECO of a grant or a video carries its own words, so it is never a candidate.

The query reads the ledger directly, 4 seconds around the rows shown: 2 to reach the payment, 2 more to see whether another XP row also claims it. Filter and page do not limit it.

The XP row takes the payment's readable reason. If that payment's task is unknown, it shows the payment's stored text, which is still true.

### D6. Reasons of new rows are shown as stored

For rows written by ecohubsOS the stored reason is already readable ("Paint the gate", "Late: Paint the gate", "Thanks to Ana"). The link is found through `source_type`, so a task that was renamed later still links. The stored text is kept because it is what was true at the time.

### D7. What cannot be used is ignored

`parseFilter` drops an unknown type, a day that does not exist and a member without transactions. The page and the CSV share it, and the controls are filled from its result, so the totals always belong to what the controls say. Rejected: a 400, which would give an error page for a mistyped URL.

### D8. Filter form

A plain `GET` form with two selects, two date inputs and one button. SvelteKit turns it into a client-side navigation and it works without JavaScript. Rejected: applying each change at once. A date input reports half-typed years as valid dates, and moving through a select with the keys would reload the list at every step. The selects are native, like the filter on Manage members.

### D9. CSV

`$lib/server/csv.ts` writes one cell at a time: a number as it is; text always quoted, quotes doubled, with a leading apostrophe when it could start a formula. Full-width `＝＋－＠` are included because some spreadsheets read them as their ASCII forms. Lines end in CRLF and the file starts with a byte order mark, without which Excel shows "Tomás" wrongly. Member names are written by members, so they go through the same guard.

## Risks / Trade-offs

- [The CSV is built in memory] → 100,000 rows are 13 MB. Far from today's size.
- [A name may be shared by two members] → the filter list adds the email address to names that occur twice. The table links to the profile, and the CSV has the member's id.
- [The CSV holds personal data once it is downloaded] → only admins can, it holds no email addresses, and it is sent with `no-store`.
- [Apostrophes show in some programs] → the accepted cost of the guard. Only text cells that start with one of those characters are affected.
