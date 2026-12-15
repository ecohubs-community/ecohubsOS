## MODIFIED Requirements

### Requirement: What an approved task pays

On approval the assignee SHALL be paid, in the same transaction as the approval: ECO = round(base × (1.25 if `bonus_earned` else 1) − (0.1 × base if `went_overdue` else 0)), and XP = `xpFromEco` of that ECO. Boosts held on the task SHALL be paid in full on top, after the XP is computed, so a boost never creates XP. The task's own ECO and XP SHALL be one `task_reward` ledger credit whose source is the approval's `task_events` row; each boost SHALL be its own `boost_payout` credit whose source is the `task_boosts` row.

#### Scenario: On time

- **WHEN** an Easy task (100 ECO) whose first work came in on time is approved
- **THEN** the assignee gets 125 ECO and 188 XP

#### Scenario: Late

- **WHEN** an Easy task that went overdue is approved, with no on-time first proof
- **THEN** the assignee gets 90 ECO and 135 XP

#### Scenario: On time first, late after changes

- **WHEN** the first work came in on time, changes were asked for, and the second send came after the new due date
- **THEN** the assignee gets 115 ECO and 173 XP

#### Scenario: Boosts never create XP

- **WHEN** the payout is computed for a 100 ECO on-time task with boosts of 25 and 50
- **THEN** ECO is 200 and XP is 188
