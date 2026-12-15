# offcoin-import Specification

## Purpose

A one-time cutover import moves each Offcoin transaction into the ledger, reconciles every balance with Offcoin, and reports anyone it cannot match, so no earned point is lost or invented.

## Requirements

### Requirement: Identity resolver

The system SHALL resolve a person to an ecohubsOS user by trying, in order: a Puckstack user id read from an Offcoin alias (`puckstack:{workspace}:{userId}` for our workspace, then `puckstack:{userId}`); that id against `user.puckstack_user_id`; the Puckstack user's email against an ecohubsOS email ignoring case, never to a user already linked to a different Puckstack id. Anyone left SHALL be reported as unmatched with the reason.

#### Scenario: Legacy alias only

- **WHEN** an Offcoin member carries only `puckstack:P1` and an ecohubsOS user has Puckstack id P1
- **THEN** the member resolves to that user via the Puckstack id

#### Scenario: Another workspace's alias

- **WHEN** an Offcoin member carries only `puckstack:OTHER:P1` and OTHER is not our workspace
- **THEN** the member is unmatched

#### Scenario: Email fallback

- **WHEN** no user has Puckstack id P2 and P2's Puckstack email is `Ana@Example.com` and an unlinked user has `ana@example.com`
- **THEN** the member resolves to that user via email

#### Scenario: Email of someone linked elsewhere

- **WHEN** P2's email matches a user whose Puckstack id is P9
- **THEN** the member is unmatched

### Requirement: Offcoin history becomes ledger rows

The importer SHALL turn each `token_transactions` and `xp_transactions` row of the tenant's matched members into one `import` ledger row with its original amount, reason and date, sourced from the Offcoin transaction id, and SHALL be safe to run twice.

#### Scenario: Second run

- **WHEN** the importer runs twice against the same databases
- **THEN** the second run adds no rows and the balances are unchanged

### Requirement: Sums must equal Offcoin's balances

After importing, for every matched member the importer SHALL compare the sum of that member's imported rows with Offcoin's `token_balance` and `xp`, and SHALL record any difference as one `adjustment` row named "Offcoin balance correction", listed in the report.

#### Scenario: Admin change without a transaction

- **WHEN** a member's Offcoin balance is 50 ECO but their transactions sum to 40
- **THEN** one correction row of +10 ECO is written and the report lists it

### Requirement: Exited members end at zero

The importer SHALL import the history of a matched user whose membership has ended and then bring them to zero with one `adjustment` row, listed in the report.

#### Scenario: Offcoin member of someone who left

- **WHEN** a matched user is exited and their Offcoin member holds 25 ECO
- **THEN** their imported rows are kept, one adjustment of -25 ECO is written, and their balance is 0

### Requirement: Cache rebuilt and verified

The importer SHALL set every user's `eco` and `xp` to their ledger sums and SHALL fail verification when any user's cache differs from their sum, when two Offcoin members resolve to one user, when a needed correction cannot be written, when a user would end with a negative balance, or when the tenant uses independent balances.

#### Scenario: Clean import

- **WHEN** the import finishes without problems
- **THEN** every user's cache equals their ledger sum and the script exits 0

#### Scenario: Verification fails

- **WHEN** two Offcoin members resolve to one user during a real run
- **THEN** nothing is written to the target and the script exits 1

### Requirement: Dry run and report

The importer SHALL support `--dry-run`, which runs every step and rolls them back, and SHALL print a report with each matched member's Offcoin and ledger figures, corrections, unmatched members (flagging any with points), and grant or video transaction ids with no imported row. It SHALL export the achievements and permissions members hold to a JSON file without importing them.

#### Scenario: Dry run writes nothing

- **WHEN** the importer runs with `--dry-run`
- **THEN** the report shows what would be imported and the target database is unchanged

#### Scenario: Unmatched member with points

- **WHEN** an Offcoin member with 30 XP resolves to nobody
- **THEN** the report lists them as needing a manual match
