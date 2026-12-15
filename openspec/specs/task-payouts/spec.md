# task-payouts Specification

## Purpose

What an approved task pays in ECO and XP, the on-time bonus and the late penalty, and the finishing bonus of a task with steps, split by what each step pays. Payments are ledger credits in the approval's transaction; XP never comes from boosts.
## Requirements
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

### Requirement: When the on-time bonus is earned

`bonus_earned` SHALL be set when the current assignee's first proof arrives at or before `due_at` and the task has not gone overdue. It SHALL be cleared on every take, takeover and hand-over. A request for changes SHALL keep it.

#### Scenario: The bonus survives a request for changes

- **WHEN** work sent in on time comes back with changes asked for, and is sent again within the 7 new days
- **THEN** the approval pays the +25%

#### Scenario: Keeping an overdue task does not bring the bonus back

- **WHEN** an assignee keeps an overdue task for 3 more days and sends in work the next day
- **THEN** `bonus_earned` stays false

#### Scenario: The next person does not inherit the bonus

- **WHEN** a task whose first proof came in on time is released and someone else takes it
- **THEN** `bonus_earned` is false for them until their own first proof

### Requirement: Going overdue lowers the reward for whoever finishes it

`went_overdue` SHALL be set when the task becomes overdue, SHALL stay set through takeover, hand-over and keep, and SHALL be cleared when the task goes back to the list (given back, released or reopened), because the next person starts fresh.

#### Scenario: Taken over at the lower reward

- **WHEN** Lea takes over an overdue Easy task and finishes it in time
- **THEN** she is paid 90 ECO

#### Scenario: Back on the list at full reward

- **WHEN** an overdue task is released after 48 hours and Ana takes it
- **THEN** it pays Ana 100 ECO, or 125 if she sends it in on time

### Requirement: Penalties

An automatic release, a takeover that completes without an answer, and giving back an overdue task SHALL each take round(0.1 × base) ECO from the old assignee as one `task_penalty` debit (never below zero, never XP), whose source is that transition's `task_events` row.

#### Scenario: Penalty bigger than the balance

- **WHEN** a member with 4 ECO is released from an overdue Easy task
- **THEN** their ECO is 0 and the penalty row records -4

### Requirement: The finishing bonus of a task with steps

When every step of a group is settled (done or cancelled, or archived after either) and at least one was done, each person who did a done step SHALL be paid that step's share of the group's bonus, where shares split the bonus by the steps' base ECO (largest remainder, so shares add up to the bonus) over all steps, cancelled ones included. A person who did several steps SHALL get one `group_bonus` credit for their total with XP = `xpFromEco` of each share, summed. The credit's source SHALL be the group, so it is paid at most once per person. Settlement SHALL run after every approval and every cancel of a step. When a step's size is edited and no step of the group is done yet, the group's bonus SHALL be worked out again from the new step rewards; once a step is done it SHALL stay as it was.

#### Scenario: Split by what each step pays

- **WHEN** a group of 250, 100 and 100 ECO steps with a 45 ECO bonus is finished by Maya, Jonas and Ana
- **THEN** Maya gets 25 ECO and 38 XP, Jonas and Ana 10 ECO and 15 XP each

#### Scenario: One person did two steps

- **WHEN** Jonas did both 100 ECO steps
- **THEN** Jonas gets one bonus credit of 20 ECO and 30 XP

#### Scenario: The last open step is cancelled

- **WHEN** steps 1 and 2 are done and a steward cancels step 3
- **THEN** the bonus shares for steps 1 and 2 are paid at the cancel

#### Scenario: A cancelled step's share is not paid

- **WHEN** step 3 is cancelled and steps 1 and 2 are done
- **THEN** the bonus is paid when step 2 is approved, 25 and 10 ECO, and the 10 for step 3 is not paid

### Requirement: Payouts refuse members who left

A payout SHALL read the assignee's membership status inside its transaction and SHALL NOT credit an exited member; the approval still completes.

#### Scenario: Assignee's membership ended under the approval

- **WHEN** the approval's transaction reads the assignee's status as exited (their exit has not yet released the task)
- **THEN** the task is done and no ledger row is written for them

