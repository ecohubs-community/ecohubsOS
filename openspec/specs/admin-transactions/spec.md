# admin-transactions Specification

## Purpose

Showing admins every change to a member's ECO and XP: what happened, why and who caused it, with filters, totals and a file to download. Read-only.

## Requirements
### Requirement: Only admins see transactions

`/org/transactions` and its CSV download SHALL be available only to an active EcoHubs Admin. Anyone else who is signed in SHALL get 403 from both. A visitor without a session SHALL be sent to the login page by the page and get 401 from the download. The menu SHALL show "Transactions" only to those who can open it.

#### Scenario: Steward, member and trial member

- **WHEN** a steward, a member or a trial member opens the page or requests the CSV
- **THEN** each request is refused with 403 and no transaction is sent

#### Scenario: Admin on standby

- **WHEN** an admin whose membership is on standby requests the CSV
- **THEN** it is refused with 403, as the page is

#### Scenario: Not signed in

- **WHEN** a visitor opens the page, or requests the CSV
- **THEN** the page sends them to the login page and the CSV answers 401

### Requirement: The list

The page SHALL list ledger rows newest first, 50 per page, each with its date and time, member, signed ECO, signed XP, type in everyday words, reason, and the person who caused it when one is recorded. Rows with the same time SHALL always come in the same order, so that no row is repeated or skipped between pages. A page number past the end SHALL show the last page, and one that is not a whole number above zero the first. Times SHALL be shown in UTC and the page SHALL say so. The page SHALL change nothing in the database.

#### Scenario: Several rows in one second

- **WHEN** 120 transactions share one second and an admin reads pages 1, 2 and 3
- **THEN** every transaction appears exactly once

#### Scenario: Page past the end

- **WHEN** an admin opens `?page=99` and there are 3 pages
- **THEN** page 3 is shown

#### Scenario: Nothing recorded

- **WHEN** a transaction has no person who caused it, or no reason
- **THEN** the person is left blank, and the reason reads "No reason recorded"

#### Scenario: No transactions at all

- **WHEN** the ledger is empty
- **THEN** the page says that there are no transactions yet

### Requirement: Links to the task and the member

A transaction caused by a task event, a boost, a finished task with steps or a thank-you for a task SHALL link its reason to that task; a task with steps SHALL link to its first step. The member's name SHALL link to their profile when that profile is listed, and be plain text otherwise. A transaction whose task no longer exists SHALL keep its stored reason without a link.

#### Scenario: Task payment

- **WHEN** a member was paid for the task "Paint the gate"
- **THEN** the reason "Paint the gate" links to that task

#### Scenario: Thanks without a task

- **WHEN** a thank-you was sent from a profile
- **THEN** its reason has no link

#### Scenario: Member who left

- **WHEN** a transaction belongs to a member whose membership has ended
- **THEN** their name shows without a link

### Requirement: Filters and totals

The list SHALL be filterable by member, by type and by first and last day (UTC, both included), in any combination, with the filter in the URL as `member`, `type`, `from` and `to`. The page SHALL show the number of transactions and the sum of ECO and of XP over the whole filter, not just the page shown. A value it cannot use (an unknown member or type, a day that does not exist) SHALL be ignored, and the filter controls SHALL show what is really applied. Moving between pages SHALL keep the filter; changing the filter SHALL return to page 1.

#### Scenario: Last day is included

- **WHEN** the filter runs to 2026-12-14 and a transaction happened at 23:59:59 UTC that day and another one second later
- **THEN** the first is listed and the second is not

#### Scenario: Totals cover every page

- **WHEN** a filter matches 120 transactions of +10 ECO each
- **THEN** the page lists 50 of them and the total reads +1,200 ECO

#### Scenario: Unknown type in the URL

- **WHEN** an admin opens `?type=nonsense`
- **THEN** all transactions are listed and the type filter shows "All types"

#### Scenario: No match

- **WHEN** no transaction matches the filter
- **THEN** the page says so and offers to clear the filter

### Requirement: Imported task reasons show the task

For a row of kind `import` sourced from an Offcoin transaction whose reason is a Puckstack task phrase followed by a task id (`Task completed`, `Task completed (dispute resolved)`, `Released task`, `Abandoned task` or `Task taken over`), the id SHALL be looked up in `tasks.legacy_puckstack_id`, and the reason SHALL show the phrase with the task's title and link to the task. When no task matches, the stored text SHALL be shown unchanged. The stored row SHALL NOT be changed.

#### Scenario: Known task

- **WHEN** an imported row says "Task completed: abc" and the task with Puckstack id abc is "Paint the gate"
- **THEN** it reads "Task completed: Paint the gate" and links to that task

#### Scenario: Unknown task

- **WHEN** an imported row says "Released task: xyz" and no task has that Puckstack id
- **THEN** it reads "Released task: xyz" without a link

#### Scenario: The same words outside the import

- **WHEN** a steward's grant has the reason "Task completed: abc"
- **THEN** it is shown as written

### Requirement: Imported XP without a reason

An imported XP row with the reason `API: addXp` whose `source_id` is the `offcoin_xp_tx_id` of a `reward_grants` row SHALL show that grant's reason. Any other such row SHALL take the reason and link of the imported ECO payment it belongs to: a task payment or quest bonus of the same member, at most 2 seconds away, where the XP equals `xpFromEco` of the ECO. This SHALL happen only when exactly one such payment fits and that payment fits no other `API: addXp` row; otherwise the reason SHALL read "Imported XP" without a link. The search SHALL cover the whole ledger, whatever filter or page is shown.

#### Scenario: One payment fits

- **WHEN** a member has an `API: addXp` row of 150 XP and, one second earlier, "Task completed: abc" for 100 ECO
- **THEN** the XP row shows the same task title and link as the payment

#### Scenario: A steward's reward

- **WHEN** an `API: addXp` row is the XP of a grant with the reason "Ran the workshop"
- **THEN** it reads "Ran the workshop"

#### Scenario: Two payments in one second

- **WHEN** a member has payments of 100 and 50 ECO and `API: addXp` rows of 150 and 75 XP, all in the same second
- **THEN** 150 XP shows the task of the 100 ECO and 75 XP the task of the 50 ECO

#### Scenario: Two equal payments in one second

- **WHEN** a member has two payments of 100 ECO and two `API: addXp` rows of 150 XP in the same second
- **THEN** both XP rows read "Imported XP"

#### Scenario: One payment, two XP rows

- **WHEN** a member has one payment of 100 ECO and two `API: addXp` rows of 150 XP within 2 seconds of it
- **THEN** both XP rows read "Imported XP"

#### Scenario: No payment fits

- **WHEN** the only payment is 3 seconds away, or of another amount, or of another member
- **THEN** the XP row reads "Imported XP"

#### Scenario: The payment is outside the filter

- **WHEN** the payment is one second before midnight, the XP row at midnight, and the filter starts on the later day
- **THEN** the XP row still shows the payment's task

### Requirement: Imported rewards name who gave them

For an imported row without a recorded person, the giver SHALL be taken from the `reward_grants` row whose `offcoin_eco_tx_id` (for an ECO row) or `offcoin_xp_tx_id` (for an XP row) is the row's `source_id`. Without such a grant the person SHALL stay blank.

#### Scenario: Steward reward from before the ledger

- **WHEN** Rita gave a reward that was recorded with Offcoin transaction ids e1 and x1
- **THEN** the imported rows e1 and x1 both name Rita

#### Scenario: Imported payment

- **WHEN** an imported task payment has no matching grant
- **THEN** no person is shown

### Requirement: CSV download

The download SHALL contain every transaction of the filter in the page's order, with a heading line and the columns date and time (UTC), member, member id, ECO, XP, type, reason, person who caused it, and transaction id, using the same readable reasons and names as the page. It SHALL be UTF-8 that a spreadsheet recognizes. A text cell that a spreadsheet could read as a formula (one starting with `=`, `+`, `-`, `@`, their full-width forms, a tab, a carriage return or a line feed, also after spaces) SHALL be stored with a leading apostrophe. ECO and XP SHALL be plain numbers, negative ones included. The answer SHALL NOT be cached.

#### Scenario: All pages

- **WHEN** an admin downloads a filter that matches 120 transactions
- **THEN** the file has 121 lines

#### Scenario: Two members with the same name

- **WHEN** two members are both called Ana
- **THEN** their rows carry different member ids

#### Scenario: A reason that looks like a formula

- **WHEN** a reason is `=HYPERLINK("http://x","y")`
- **THEN** the cell starts with an apostrophe and its quotes are escaped

#### Scenario: Negative amount

- **WHEN** a member lost 10 ECO
- **THEN** the ECO cell is `-10`, without an apostrophe

#### Scenario: Commas, quotes and line breaks

- **WHEN** a reason contains a comma, a double quote or a line break
- **THEN** it stays one cell

