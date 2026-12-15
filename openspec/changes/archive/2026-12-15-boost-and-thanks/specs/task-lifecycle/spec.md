## MODIFIED Requirements

### Requirement: Cancel, reopen, archive, release

The creator SHALL be able to cancel their own task while it is open and nobody holds it. A viewer with `task.manage` (Steward, Admin) SHALL be able to cancel a task in any state but `done`, `cancelled` and `archived`; release a task someone holds (`taken`, `overdue`, `changes_requested`) back to `open` without penalty; reopen a `cancelled` task (to `open`); archive a `done` or `cancelled` task. Cancelling SHALL clear the assignee and any takeover request without penalty, and SHALL return the boosts held on the task to the people who gave them. Reopening SHALL NOT take returned boosts again. A `done` task SHALL never go back to open.

#### Scenario: A creator cancels an untaken task

- **WHEN** the creator cancels their open task that nobody took
- **THEN** it is cancelled and leaves For you

#### Scenario: A creator cannot cancel a taken task

- **WHEN** the creator tries to cancel a task Ana is doing
- **THEN** the server refuses and only a steward can cancel it

#### Scenario: A steward releases without penalty

- **WHEN** a steward releases a task Jonas holds
- **THEN** it is open again and Jonas's ECO is unchanged

#### Scenario: A boosted task is cancelled

- **WHEN** a steward cancels a task Ana boosted with 50 ECO
- **THEN** Ana has her 50 ECO back in the same step
