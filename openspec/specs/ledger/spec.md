# ledger Specification

## Purpose

ECO and XP live in ecohubsOS's own append-only ledger. Every change is one row sourced from the event that caused it, written in the same transaction as the cached totals on `user`, and a repeated event never pays twice. XP drives the automatic trial → member promotion.

## Requirements

### Requirement: Every ECO and XP change is a ledger entry

The system SHALL record every runtime change to a member's ECO or XP as one `ledger_entries` row with the signed amounts, a kind, the causing event as source (type and id), the acting user if any, a reason and a timestamp, and SHALL update `user.eco` and `user.xp` in the same synchronous database transaction as that row.

#### Scenario: A credit updates the cache with its row

- **WHEN** a member with 10 ECO and 20 XP is credited 5 ECO and 8 XP
- **THEN** one ledger row with eco 5 and xp 8 exists and the member's cached balance is 15 ECO and 28 XP

#### Scenario: A failed write leaves nothing behind

- **WHEN** a credit names a user id that does not exist
- **THEN** the call throws and no ledger row is written

#### Scenario: Invalid amounts are refused

- **WHEN** a credit is asked for a negative, fractional or zero-and-zero amount
- **THEN** the call throws and nothing is written

### Requirement: A source pays at most once

The system SHALL treat a second entry with the same kind, source type, source id and user as a duplicate: it SHALL return the existing row, mark the result as a duplicate and change no balance.

#### Scenario: The same grant credited twice

- **WHEN** a credit for source `reward_grant` / G is made twice for the same member
- **THEN** there is one ledger row for G and the member's balance rose once

### Requirement: Debits never take a balance below zero

The system SHALL take at most the member's current ECO and XP in a debit and SHALL record the amount actually taken.

#### Scenario: Penalty larger than the balance

- **WHEN** a member with 4 ECO is debited 10 ECO
- **THEN** their ECO is 0 and the ledger row records -4

#### Scenario: Penalty against an empty balance

- **WHEN** a member with 0 ECO is debited 10 ECO for event E
- **THEN** a row with eco 0 is recorded for E, so a second debit for E is a duplicate

### Requirement: Spending refuses past the balance

The system SHALL take spent ECO with a conditional update that only succeeds while the balance covers the amount, in the same transaction as the caller's own row, and SHALL refuse (rolling back that transaction) when it does not.

#### Scenario: Spend within the balance

- **WHEN** a member with 50 ECO spends 30
- **THEN** their ECO is 20 and the row records -30

#### Scenario: Spend past the balance

- **WHEN** a member with 20 ECO spends 30 inside a transaction that also inserted another row
- **THEN** the spend throws an insufficient-balance error, the member keeps 20 ECO, and neither row exists

#### Scenario: Two spends that together exceed the balance

- **WHEN** a member with 50 ECO makes two spends of 30 one after the other
- **THEN** the first succeeds and the second is refused

### Requirement: Level comes from XP

The system SHALL compute a member's level as floor(√(XP / 100)) from `user.xp` and SHALL never store it.

#### Scenario: Level thresholds

- **WHEN** a member has 99, 100, 899 or 900 XP
- **THEN** their level is 0, 1, 2 or 3

### Requirement: Promotion follows XP

After a transaction that added XP commits, the system SHALL call `promoteIfEligible` with the member's new level; a duplicate credit or a credit without XP SHALL NOT call it. A promotion failure SHALL NOT fail the credit.

#### Scenario: A trial member reaches Level 1

- **WHEN** an active trial member with 90 XP is credited 15 XP
- **THEN** promotion is attempted with level 1 and, when Authentik accepts, they hold the Member group with a `membership_events` row whose reason is "Reached Level 1"

#### Scenario: Promotion fails, the request retries it

- **WHEN** an active trial member at Level 1 or above makes a request and their last promotion attempt was more than 15 minutes ago or never
- **THEN** a promotion attempt is made without delaying the request

#### Scenario: Two attempts at once

- **WHEN** a credit's promotion and a request's retry run for the same member at the same time
- **THEN** Authentik is asked once and one `membership_events` row is written

#### Scenario: The retry is throttled

- **WHEN** the same trial member makes a second request within 15 minutes of an attempt
- **THEN** no promotion attempt is made

### Requirement: Admin promotion sweep

The system SHALL offer admins `POST /api/admin/promotion-sweep` that attempts promotion for every active trial member whose level earns Member, and with `dryRun` only lists them.

#### Scenario: Dry run

- **WHEN** an admin posts `{ "dryRun": true }`
- **THEN** the response lists the eligible members and nobody's groups change

#### Scenario: Not an admin

- **WHEN** a non-admin posts to the sweep
- **THEN** the request is refused with 403

### Requirement: Steward grants write to the ledger

The system SHALL record a grant as a `reward_grants` row and a `grant` ledger credit sourced from that row, in one transaction, and SHALL allow grants to every member who has not exited, whether or not they have a Puckstack id.

#### Scenario: Grant to a member without a Puckstack id

- **WHEN** a steward grants 20 ECO with a reason to an active member who has no Puckstack id
- **THEN** the grant succeeds, the member gains 20 ECO and 30 XP, and the ledger row points at the grant

#### Scenario: Grant that crosses a level

- **WHEN** a grant takes a member from 90 XP to 105 XP
- **THEN** the result reports a level-up to Level 1

#### Scenario: Two grants at once past the daily cap

- **WHEN** a steward with 60 XP left today sends two 40-XP grants at the same moment
- **THEN** one succeeds and the other is refused with the remaining allowance

#### Scenario: Recipient list

- **WHEN** a steward opens the rewards app
- **THEN** every member who has not exited, other than the steward, is offered as a recipient with their ledger level

### Requirement: Wayfinder rewards write to the ledger

The system SHALL pay a watched video by claiming the watch row and crediting a `video` entry sourced from that watch row in one transaction, for every member regardless of Puckstack id, and SHALL never pay the same watch twice.

#### Scenario: Member without a Puckstack id watches a video

- **WHEN** a member without a Puckstack id finishes a video that pays 20 ECO
- **THEN** they receive 20 ECO and 30 XP and the watch row is settled

#### Scenario: Two payouts race

- **WHEN** the reward for one watch is requested twice
- **THEN** exactly one ledger row exists for that watch

### Requirement: Paying every unpaid watch once

The admin Wayfinder backfill SHALL create the welcome-video watch row for every member who watched the introduction, then pay every unclaimed watch row of any video for members who have not exited, and SHALL report, never retry, rows claimed but never settled.

#### Scenario: Watch recorded before the member could be paid

- **WHEN** the backfill runs and an active member has an unclaimed watch row
- **THEN** the watch is paid once, and a second run pays nothing

#### Scenario: Exited member

- **WHEN** the backfill runs and an exited member has an unclaimed watch row
- **THEN** nothing is paid to them

### Requirement: Exit zeroes balances

When a membership ends, the system SHALL write one `adjustment` entry that brings the member's ECO and XP to zero, sourced from the exit's `membership_events` row, instead of deleting anything in Offcoin.

#### Scenario: Member leaves with points

- **WHEN** a member with 120 ECO and 300 XP exits
- **THEN** a row with eco -120 and xp -300 exists, their balance is 0 ECO and 0 XP, and their earlier rows remain
