# member-balances Specification

## Purpose

Every screen that shows a member's ECO, XP or level reads the ledger totals on the user row; nothing reads Offcoin.

## Requirements

### Requirement: Balances are read from the ledger cache

The system SHALL read a member's ECO, XP, level and progress from `user.eco` and `user.xp` through one helper (`balances(userId)`, or `toBalances` when the row is already loaded), and SHALL NOT read the `offcoin_*` columns or call Offcoin to display or gate anything.

#### Scenario: No Offcoin cache reads remain

- **WHEN** the source tree outside the importer is searched for reads of `offcoinXp`, `offcoinEco`, `offcoinLevel`, `offcoinSyncedAt` or `offcoinMemberId`
- **THEN** nothing is found

### Requirement: Policy context uses the ledger level

`getMemberContext` SHALL set `level` to `getLevel(user.xp)` of the signed-in member.

#### Scenario: Member at 400 XP

- **WHEN** a member with 400 XP asks for a capability that unlocks at a level
- **THEN** the policy sees level 2

### Requirement: Header and Home show the member's balance

The member area layout SHALL send the signed-in member's balances, and the header and the Home card SHALL show level, XP with progress to the next level, and ECO from them for every member, including members without a Puckstack id.

#### Scenario: Member without a Puckstack id

- **WHEN** a member with no Puckstack id and 150 XP, 40 ECO opens Home
- **THEN** the header shows Level 1, 150 / 400 XP and 40 ECO

#### Scenario: Header after a video reward

- **WHEN** a member finishes a video that pays them
- **THEN** the header shows the new XP and ECO without a reload

### Requirement: Members list shows ledger figures

The admin Members list SHALL show each account's ECO, XP and level from the ledger cache, never empty.

#### Scenario: Member who never earned anything

- **WHEN** an admin opens the Members list and a member has no ledger rows
- **THEN** that member shows 0 XP, 0 ECO, Level 0

### Requirement: Profiles always show points

The member profile page SHALL show the owner's level, XP and ECO for every member, with no rule hiding them when there is no Offcoin link.

#### Scenario: Profile of a member without an Offcoin link

- **WHEN** a member opens the profile of someone who never linked Offcoin
- **THEN** the profile shows their level, XP and ECO

### Requirement: Wording names levels, not Offcoin

Member-facing copy SHALL say "Level" rather than "Offcoin level", and SHALL NOT tell members that XP and ECO come from Puckstack or Offcoin.

#### Scenario: Locked capability message

- **WHEN** a trial member at Level 0 is denied a capability that unlocks at Level 1
- **THEN** the message reads "… unlocks when you reach Level 1. You're at Level 0."

### Requirement: Public members API is gone

The system SHALL NOT serve `/api/public/members`.

#### Scenario: Old website call

- **WHEN** anything requests `/api/public/members`
- **THEN** it gets 404
