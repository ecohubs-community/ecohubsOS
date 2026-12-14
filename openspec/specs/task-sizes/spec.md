# task-sizes Specification

## Purpose

The four task sizes and what each pays, kept in one isomorphic table (`$lib/tasks/sizes.ts`) that the create form and the server both read, with XP always derived by the grant rule.

## Requirements

### Requirement: Four task sizes with fixed ECO amounts

The system SHALL define exactly four task sizes, in this order, each with an id, a name, a one-line description and a base ECO amount:

| id        | Name    | Description                  | ECO |
| --------- | ------- | ---------------------------- | --- |
| `trivial` | Trivial | A quick fix or a small tweak | 30  |
| `easy`    | Easy    | Under an hour                | 100 |
| `medium`  | Medium  | One to four hours            | 250 |
| `hard`    | Hard    | Four to eight hours          | 475 |

The table SHALL live in one isomorphic module, `$lib/tasks/sizes.ts`, with no server-only imports, so the create form and the server read the same numbers.

#### Scenario: Sizes come in order from small to large

- **WHEN** code lists the task sizes
- **THEN** it gets Trivial, Easy, Medium, Hard in that order, with 30, 100, 250 and 475 ECO

#### Scenario: The module is safe for the browser

- **WHEN** a client component imports `$lib/tasks/sizes`
- **THEN** the import graph contains no `$lib/server` module

### Requirement: XP is derived from ECO by the grant rule

Each size's XP SHALL be computed from its ECO with `xpFromEco` from `$lib/policy`, which multiplies by `POLICY.grants.ecoToXpRatio` and rounds half up. The sizes module SHALL NOT hold its own XP numbers or its own ratio.

#### Scenario: XP at the current ratio of 1.5

- **WHEN** the ratio is 1.5
- **THEN** Trivial gives 45 XP, Easy 150, Medium 375 and Hard 713 (475 × 1.5 = 712.5, rounded up)

#### Scenario: Grants and tasks agree

- **WHEN** a steward grants the same ECO as a size pays
- **THEN** the grant's XP equals that size's XP

### Requirement: Recognising a size id

The module SHALL provide a type guard that accepts exactly the four size ids and rejects anything else, so request bodies can be checked before use.

#### Scenario: Unknown value

- **WHEN** the guard is given `"huge"`, `"Medium"`, `""`, `null` or a number
- **THEN** it returns false

#### Scenario: Known value

- **WHEN** the guard is given `"medium"`
- **THEN** it returns true

### Requirement: One wording for a reward

The module SHALL format a reward as `"<ECO> ECO · <XP> XP"` (for example `"250 ECO · 375 XP"`), so every place that shows a size's reward reads the same.

#### Scenario: Formatting Medium

- **WHEN** Medium's reward is formatted
- **THEN** the text is `250 ECO · 375 XP`
